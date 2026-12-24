/**
 * 配符引擎 / Tick 公式自動測試
 * 用法：npm test
 *
 * 會先用 rolldown 把 src/lib 的純邏輯打包到 .tmp/engine.mjs，再用 Node 執行。
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUNDLE = path.join(ROOT, ".tmp/engine.mjs");

await fs.mkdir(path.dirname(BUNDLE), { recursive: true });
const build = spawnSync(
  process.execPath,
  [
    path.join(ROOT, "node_modules/rolldown/bin/cli.mjs"),
    "scripts/engine-entry.ts",
    "--platform", "node",
    "--format", "esm",
    "--file", BUNDLE,
    "--logLevel", "warn",
  ],
  { cwd: ROOT, stdio: "inherit" },
);
if (build.status !== 0) throw new Error("rolldown bundle 失敗");

const engine = await import(`${pathToFileURL(BUNDLE).href}?t=${Date.now()}`);
const {
  tickOf, speedForTick, tickInfo, speedNeededForTick, simulateOrder, optimize, maxSpeedBound,
  baseStats, bonusFromBuildings, parseAccountJSON, MONSTERS, runeSpeed,
  emptyAccum, addRuneToAccum, runeValue, computeSkillDamage, skillsForMonster,
  runeScore, runeScoreRaw, scoreOfStat, runeEfficiency,
  SWOP_EFFICIENCY_WEIGHTS, normalizeEfficiencyWeights, setActiveEfficiencyWeights, getActiveEfficiencyWeights,
  grindMax, grindStoneMax, grindGradeFor, grindCapsFromStock, matchingGrindstones,
  analyzeRune, planScore, planMaterials, planWithStock, maxScoreWithStock,
  analyzeEnchant, analyzeEnchantScore, maxGrindRune, sortEnchantScoreTargets,
  ENCHANT_SCORE_SORTS, gemMaxValue, enchantGrindMax, projectRune, slotAllowsStat, sortEnchantTargets,
  gemFitsRune, matchingEnchantGems, heldGemLabel, heldMaterialsLabel,
  gemStoneMax, gemValueFromStock, grindValueFromStock, maxScoreWithEnchantStock, buildRuneUseCounts,
  filterEnchantByStock, filterEnchantScoreByStock, ENCHANT_MAIN_STATS,
  defaultBonus, finalizeStats, statsForRunes, buildsOf, ehpWithSkills, effectiveSetCounts,
  artifactFlat, artifactMainText, artifactSubText, artifactDamageBonus, artifactKindText, artifactTypeText,
  artifactAdditionalDamage, artifactEligible, artifactAutoLabels, artifactSpeedBuffPct, artifactScore,
  buildRankIndex, artifactPoolKey, artifactReductionSum,
  rtaStats, rtaView,
  calculateAd, artifactAdEffects, artifactAdResult, addAdEffects,
  deckContext, spdLeaderSkill, spdLeaderApplies,
  tickFor, minSpeedForTick, tickBrackets, calcUnitSpeeds, simulateTickOrder, simulateAdvanced, swiftSetBonus,
  computeFollowPlan, mirrorTimeline, followSpeedAgainstOpponent, opponentAttackBar,
  panelSpeed, panelExtraFor, battleSpeedForPanelExtra, leadBonus, speedBuffPct, tickWithBoost, tickForSpeed, tickAfterBoost, orderSafeFloorSpeeds, followFloor,
  optimizeTeam, runeSupply, teamSetsOf, scoreTeam, TEAM_ROLE_LABELS,
  planRtaDeck,
  planRtaCombos, planToResults,
  planWorldBossUpgrade, worldBossPower, WB_DAILY_PER_POWER,
  TEAM_TEMPLATES, templateMembers, teamTemplateOf, roleObjective, objectiveOf,
  autoAssignRoles, autoAssignDancerRoles, autoAssignChillingRoles, roleSetup, hasAtbBoost,
  deckSetupFromRunes, normalizeRequiredSets, mergeLibrary,
  analyzeSiege, createSiegeState, createSiegeTowers, siegeScoreIncrement, siegeSecondsToWin,
  formatSiegeDuration, importSiegeJSON, exportSiegeJSON, SIEGE_MAP_VERSION,
  setTowerSwords, otherSiegeGuild, siegeSwordOwner,
  EMPTY_SKILL_FILTER, matchesSkill, buildBestiary, effectGroups,
  canUseFeature, normalizeMemberFeatures, DEFAULT_MEMBER_FEATURES, MEMBER_FEATURE_CATALOG,
  REQUIRED_GUILD, SAVE_MAX_AGE_DAYS, guildAllowed, checkSaveFreshness,
  EMPTY_LEADER_FILTER, matchesLeader, isLeaderFilterActive,
  buildSiegeMatches, normalizeMatchSummary, siegeMatchKey, siegeGuildKey, mergeSiegeBattles, siegeMatchLive,
  normalizeSiegeBattle, siegeWinOf, siegeFilterBattles, siegeMemberOf, siegeMemberOptions, siegeMonsterIds,
  siegeRankLabel,
  core30FourSetOf, findRtaCore30Candidates, optimizeRtaCore30,
  cleanRtaUnitWish, createEmptyRtaWish, rtaWishHasRequirements, rtaWishIsActive, rtaWishSetSummary,
  cleanRtaWishSpeedChain, createEmptyRtaWishSpeedChain,
  cleanRtaWishSavedPlans, createRtaWishSavedPlanId, RTA_WISH_SAVED_PLANS_MAX,
  planRtaWishes,
  loadRtaDeckLibrary, saveRtaDeckLibrary, sanitizeRtaDeckName, newRtaDeckId, activeRtaDeckEntry,
  RTA_DECK_LIBRARY_SUFFIX, mergeRtaDeckLibraries, parseRtaDeckLibrary,
} = engine;

/** 技能資料（判斷提條技能用） */
const SKILLS = JSON.parse(await fs.readFile(path.join(ROOT, "public/data/skills.json"), "utf8"));

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

/* ── 1. Tick 公式 ─────────────────────────────── */
console.log("\n[1] Tick 公式");
check("Tick 5 = 286 速", () => {
  assert.equal(speedForTick(5), 286);
  assert.equal(tickOf(286), 5);
  assert.equal(tickOf(285), 6);
});
check("Tick 6 / 7 門檻", () => {
  assert.equal(speedForTick(6), 239);
  assert.equal(speedForTick(7), 205);
  assert.equal(tickOf(239), 6);
  assert.equal(tickOf(205), 7);
});
check("RTA 模式（0.015%）", () => {
  assert.equal(speedForTick(5, true), 1334);
  assert.equal(tickOf(1334, true), 5);
});
check("tickInfo 顯示下一階還差多少", () => {
  const info = tickInfo(280);
  assert.equal(info.tick, 6);
  assert.equal(info.need, 286);
  assert.equal(info.next, 6);
});

/* ── 2. 速度反推 ─────────────────────────────── */
console.log("\n[2] 速度反推（建築 + 隊長技）");
const bonus43 = {
  towerSpd: 15, towerAtk: 0, towerHp: 0, towerDef: 0,
  guildAtk: 0, guildHp: 0, guildDef: 0, guildCd: 0,
  leadSpd: 28, buffSpd: 0, useGuild: false, useElementTower: false, grind: true,
};
check("基礎 100 + 圖騰 15% + 隊長 28% → 符文需 143 速", () => {
  const need = speedNeededForTick(5, 100, bonus43);
  assert.equal(need.target, 286);
  assert.equal(need.runeSpeed, 143);
});
check("基礎速 114（Perna）→ 符文需 122 速", () => {
  const need = speedNeededForTick(5, 114, bonus43);
  assert.equal(need.target, 286);
  assert.equal(need.runeSpeed, 122);
});
check("加入 Buff 30% 後需求下降", () => {
  const need = speedNeededForTick(5, 100, { ...bonus43, buffSpd: 30 });
  assert.equal(need.runeSpeed, 113);
});

/* ── 2b. 建築預設全滿等 ───────────────────────── */
console.log("\n[2b] 建築預設全滿等");
check("一般建築 + 屬性塔 + 公會旗幟皆為滿等", () => {
  const b = defaultBonus();
  assert.equal(b.towerSpd, 15, "速度圖騰");
  assert.equal(b.towerAtk, 20, "攻擊圖騰");
  assert.equal(b.towerHp, 20, "體力圖騰");
  assert.equal(b.towerDef, 20, "防禦圖騰");
  assert.equal(b.towerCd, 25, "暴擊傷害圖騰");
  assert.equal(b.elementAtk, 21, "屬性攻擊塔");
  assert.equal(b.guildAtk, 20, "公會攻擊");
  assert.equal(b.guildHp, 20, "公會體力");
  assert.equal(b.guildDef, 20, "公會防禦");
  assert.equal(b.guildCd, 25, "公會暴傷");
  assert.equal(b.useGuild, false, "公會技能預設不計入");
  assert.equal(b.useElementTower, true);
});
check("召喚師技能不計入面板，但計入實戰數值", () => {
  const base = { hp: 10000, atk: 1000, def: 1000, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
  const bonus = defaultBonus({ leadSpd: 0, buffSpd: 0 });
  const acc = emptyAccum();
  const panel = finalizeStats(base, acc, bonus);
  const battle = finalizeStats(base, acc, bonus, false, true);
  // 面板＝遊戲內魔靈面板：只有符文 / 套裝，不含技能與圖騰
  assert.equal(panel.atk, 1000, "面板不應含攻擊圖騰 / 屬性塔");
  assert.equal(panel.hp, 10000);
  assert.equal(panel.def, 1000);
  assert.equal(panel.cd, 50, "面板不應含暴傷 +25");
  // 速度是 Tick 基礎，兩種版本都要有速度圖騰
  assert.equal(panel.spd, 100 + Math.ceil(100 * 0.15));
  assert.equal(battle.spd, panel.spd);
  // 實戰：競技場 20% + 屬性塔 21%
  assert.equal(battle.atk, 1000 + Math.ceil(1000 * 0.41));
  assert.equal(battle.cd, 50 + 25);
  // EHP 也要含一般技能
  const plainEhp = Math.floor((10000 * (1140 + 3.5 * 1000)) / 1000);
  assert.ok(battle.ehp > plainEhp, "實戰 EHP 應高於純面板");
  assert.equal(ehpWithSkills(base, acc, bonus), battle.ehp);
});
check("公會技能可獨立開關：只影響實戰版本", () => {
  const base = { hp: 10000, atk: 1000, def: 1000, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
  const bonus = defaultBonus({ leadSpd: 0, buffSpd: 0 });
  const acc = emptyAccum();
  const on = finalizeStats(base, acc, { ...bonus, useGuild: true }, false, true);
  const off = finalizeStats(base, acc, { ...bonus, useGuild: false }, false, true);
  // 攻擊：競技場 20% + 屬性塔 21% + 公會 20%
  assert.equal(on.atk, 1000 + Math.ceil(1000 * 0.61));
  assert.equal(off.atk, 1000 + Math.ceil(1000 * 0.41));
  assert.equal(on.cd, 50 + 25 + 25);
  assert.equal(off.cd, 50 + 25);
  // 不管公會開關，面板永遠不含技能
  assert.equal(finalizeStats(base, acc, { ...bonus, useGuild: true }).atk, 1000);
  // 不計屬性塔時：競技場 20% + 公會 20%
  const noElem = finalizeStats(base, acc, { ...bonus, useGuild: true, useElementTower: false }, false, true);
  assert.equal(noElem.atk, 1000 + Math.ceil(1000 * 0.4));
  assert.ok(ehpWithSkills(base, acc, bonus, true) > ehpWithSkills(base, acc, bonus, false));
});
check("statsForRunes 與 finalizeStats 結果一致（公會開關）", () => {
  const base = { hp: 10000, atk: 1000, def: 1000, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
  const bonus = defaultBonus({ leadSpd: 0, buffSpd: 0 });
  const acc = emptyAccum();
  const direct = finalizeStats(base, acc, bonus, false, true);
  const viaRunes = statsForRunes(base, [], bonus, false, true);
  assert.deepEqual(viaRunes, direct);
});

check("面板速度不含圖騰 / 隊長 / Buff，戰鬥速度才含", () => {
  const base = { hp: 10000, atk: 1000, def: 1000, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
  const bonus = defaultBonus({ towerSpd: 15, leadSpd: 28, buffSpd: 30 });
  const s = finalizeStats(base, emptyAccum(), bonus, false, false);
  assert.equal(s.panelSpd, 100);
  assert.equal(s.spd, 100 + Math.ceil((100 * (15 + 28 + 30)) / 100));
  assert.equal(s.tick, tickOf(s.spd));
});

/* ── 3. 示範帳號解析 ─────────────────────────── */
console.log("\n[3] 示範帳號");
const demoPath = path.join(ROOT, "public/demo-account.json");
const demoText = await fs.readFile(demoPath, "utf8");
const parsed = parseAccountJSON(demoText, "demo-account.json");
check("解析成功", () => {
  assert.equal(parsed.error, undefined);
  assert.ok(parsed.account);
  assert.equal(parsed.account.units.length, 44);
  assert.equal(parsed.account.runes.length, 144);
  assert.ok(parsed.account.buildings.length >= 9);
});
check("取得時間軸", () => {
  assert.equal(parsed.account?.summons?.length ?? 0, 44);
  const times = (parsed.account?.summons ?? []).map((s) => s.createdAt);
  assert.deepEqual(times, [...times].sort().reverse());
  assert.ok(times.every((t) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)));
});
check("背包 / 保管箱魔靈也會列入取得記錄", () => {
  const p = parseAccountJSON(JSON.stringify({
    unit_list: [
      { unit_id: 1, unit_master_id: 17012, class: 6, unit_level: 40, create_time: "2026-01-02 03:04:05" },
    ],
    unit_storage_normal_list: [
      { unit_id: 2, unit_master_id: 17013, class: 5, unit_level: 1, create_time: "2026-01-01 00:00:00" },
    ],
    runes: [
      { rune_id: 9, set_id: 3, slot_no: 1, class: 6, upgrade_curr: 15, pri_eff: [8, 42], sec_eff: [], occupied_id: 0 },
    ],
  }), "storage.json");
  assert.equal(p.error, undefined);
  assert.equal(p.account?.summons?.length, 2);
  assert.equal(p.account?.summons?.[0]?.unitId, 1);
  assert.equal(p.account?.summons?.[1]?.unitId, 2);
});
const account = parsed.account;
check("自動偵測速度圖騰 15%", () => {
  const b = bonusFromBuildings(account.buildings, { leadSpd: 28 });
  assert.equal(b.towerSpd, 15);
  assert.equal(b.leadSpd, 28);
  assert.equal(b.useGuild, true);
});
check("符文都有 6 個位置", () => {
  const slots = new Set(account.runes.map((r) => r.slot));
  assert.deepEqual([...slots].sort(), [1, 2, 3, 4, 5, 6]);
});
check("容忍多層包裝 / 物件索引 / 字串屬性", () => {
  const wrapped = JSON.stringify({
    save: {
      data: {
        unit_list: {
          1: { unit_id: 11, unit_master_id: 17012, stars: 6, level: 40, runes: { 0: { rune_id: 101 } } },
        },
        runes: {
          101: {
            id: 101, set: "Swift", slot: 1, grade: 6, level: 15,
            main: { type: "SPD", value: 42 },
            prefix: { type: "HP%", value: 8 },
            subs: [{ type: "CRate", value: 10 }, { t: 11, v: 8, g: 2 }],
          },
        },
        buildings: { 7: { building_master_id: 7, building_level: 15 } },
      },
    },
  });
  const p = parseAccountJSON(wrapped, "wrapped.json");
  assert.equal(p.error, undefined, p.error);
  assert.equal(p.account.units.length, 1);
  assert.equal(p.account.units[0].stars, 6);
  assert.deepEqual(p.account.units[0].runes, [101]);
  assert.equal(p.account.runes.length, 1);
  assert.equal(p.account.runes[0].set, 3);
  assert.equal(p.account.runes[0].main.t, 8);
  assert.equal(p.account.runes[0].main.v, 42);
  assert.equal(p.account.runes[0].prefix.t, 2);
  assert.equal(p.account.runes[0].subs[0].t, 9);
  assert.equal(p.account.runes[0].subs[1].g, 2);
  assert.deepEqual(p.account.buildings, [{ id: 7, level: 15 }]);
});

check("SWEX v1.1.0：合併裝備符文、遠古 class/rank、無建築等級", () => {
  const raw = {
    unit_list: [
      {
        unit_id: 501,
        unit_master_id: 17012,
        class: 6,
        unit_level: 40,
        runes: [
          {
            rune_id: 9001, occupied_id: 501, slot_no: 2, set_id: 13, class: 6, rank: 5, upgrade_curr: 15,
            pri_eff: [8, 42], prefix_eff: [0, 0], sec_eff: [[8, 10, 0, 4], [12, 8, 0, 0]],
          },
          {
            rune_id: 9002, occupied_id: 501, slot_no: 6, set_id: 15, class: 16, rank: 15, upgrade_curr: 15,
            pri_eff: [12, 48], prefix_eff: [11, 6], sec_eff: [],
          },
        ],
      },
    ],
    runes: [
      {
        rune_id: 9003, occupied_id: 0, slot_no: 4, set_id: 13, class: 6, rank: 5, upgrade_curr: 15,
        pri_eff: [9, 58], prefix_eff: [0, 0], sec_eff: [[8, 5, 0, 0]],
      },
    ],
    building_list: [{ building_master_id: 7, building_id: 1 }, { building_master_id: 9, building_id: 2 }],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "swex.json");
  assert.equal(p.error, undefined, p.error);
  assert.equal(p.account.runes.length, 3, "裝備中的符文沒有被合併");
  assert.deepEqual(p.account.units[0].runes, [9001, 9002]);
  const r1 = p.account.runes.find((r) => r.id === 9001);
  assert.equal(r1.main.t, 8);
  assert.equal(r1.subs[0].t, 8);
  assert.equal(r1.subs[1].t, 12);
  assert.equal(r1.subs[0].g, 4, "精煉值應讀取 sec_eff 第 4 欄");
  assert.equal(runeSpeed(r1), 56, "速度應包含主屬性 42 與精煉 +4");
  assert.equal(r1.set, 13);
  const r2 = p.account.runes.find((r) => r.id === 9002);
  assert.equal(r2.grade, 6, "遠古符文星級應為 class - 10");
  assert.equal(r2.ancient, true);
  assert.equal(r2.occupied, 501);
  assert.equal(p.account.buildings.length, 0, "沒有等級時不應假造 0 等建築");
  assert.ok(p.warnings.some((w) => w.includes("沒有等級欄位")), "應提示建築沒有等級");
});

check("精煉（磨石）數值完整計入：速度 28 + 5 = 33、防禦 12 + 10 = 22", () => {
  const raw = {
    unit_list: [],
    runes: [
      {
        rune_id: 9100, occupied_id: 0, slot_no: 4, set_id: 3, class: 6, rank: 5, upgrade_curr: 15,
        pri_eff: [2, 63], prefix_eff: [10, 4],
        sec_eff: [[4, 8, 0, 10], [9, 5, 0, 0], [6, 12, 1, 10], [8, 28, 0, 5]],
      },
    ],
    building_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "grind.json");
  assert.equal(p.error, undefined, p.error);
  const r = p.account.runes[0];
  const spd = r.subs.find((s) => s.t === 8);
  const def = r.subs.find((s) => s.t === 6);
  assert.equal(spd.v, 28);
  assert.equal(spd.g, 5, "速度精煉應為 +5");
  assert.equal(spd.gem, 0);
  assert.equal(def.g, 10, "防禦精煉應為 +10");
  assert.equal(def.gem, 1, "第 3 欄是寶石標記");
  assert.equal(runeSpeed(r), 33, "速度合計應為 33");
  assert.ok(r.eff > 0);
});

check("遊戲符文分數：暴擊率與速度同為 30% 上限", () => {
  // 實際案例：吸血 4 號、暴傷 +80%、固有暴擊率 +6%，
  // 副屬性 防禦% 29、速度 15、體力% 20、攻擊% 24（含精煉）→ 遊戲顯示 253 分。
  const rune = {
    id: 1, set: 11, slot: 4, grade: 6, level: 15,
    main: { t: 10, v: 80 },
    prefix: { t: 9, v: 6 },
    subs: [
      { t: 6, v: 20, g: 9, gem: 0 },
      { t: 8, v: 10, g: 5, gem: 0 },
      { t: 2, v: 11, g: 9, gem: 0 },
      { t: 4, v: 14, g: 10, gem: 0 },
    ],
    occupied: 0, ancient: false, locked: false, eff: 0, effMax: 100,
  };
  assert.equal(scoreOfStat(9, 6), 20, "暴擊率 6% 應為 20 分（6★ 上限 30%）");
  assert.equal(scoreOfStat(8, 15), 50, "速度 15 應為 50 分");
  assert.equal(scoreOfStat(10, 7), 20, "暴擊傷害 7% 應為 20 分（6★ 上限 35%）");
  assert.equal(scoreOfStat(2, 8), 20, "體力% 8% 應為 20 分（6★ 上限 40%）");
  assert.ok(Math.abs(scoreOfStat(1, 100) - 1.8666667) < 1e-4, "固定體力 100 應約 1.867 分");
  assert.equal(runeScore(rune), 253, "總分應與遊戲顯示的 253 分一致");
  assert.equal(Math.round(runeScoreRaw(rune)), 253);
});

check("符文效率：SWOP 公式（主屬性 + 副屬×權重÷6★上限 + 固有，÷2.8）", () => {
  const rune = {
    id: 2, set: 3, slot: 2, grade: 6, level: 15,
    main: { t: 8, v: 42 },
    prefix: { t: 9, v: 6 },
    subs: [
      { t: 8, v: 15, g: 0, gem: 0 },
      { t: 9, v: 10, g: 0, gem: 0 },
      { t: 2, v: 20, g: 5, gem: 0 },
      { t: 1, v: 375, g: 0, gem: 0 },
    ],
    occupied: 0, ancient: false, locked: false, eff: 0, effMax: 0,
  };
  // ratio = 1 (主屬 6★) + 15/30 + 10/30 + 25/40 + 375*0.5/1875 + 6/30 = 2.758333…
  const e = runeEfficiency(rune, true);
  const expected = ((1 + 15 / 30 + 10 / 30 + 25 / 40 + (375 * 0.5) / 1875 + 6 / 30) / 2.8) * 100;
  assert.ok(Math.abs(e.current - expected) < 1e-6, `SWOP 效率應為 ${expected.toFixed(2)}，實際 ${e.current}`);
  assert.equal(e.max, e.current, "+15 符文沒有未取得的強化次數");
  // 不含精煉時 HP% 只算 20
  const noGrind = runeEfficiency(rune, false).current;
  assert.ok(Math.abs(noGrind - ((1 + 15 / 30 + 10 / 30 + 20 / 40 + (375 * 0.5) / 1875 + 6 / 30) / 2.8) * 100) < 1e-6);
  // 自訂權重：固定體力 0 → 少掉 375*0.5/1875/2.8*100；固定體力 1 → 多一倍
  const noFlat = runeEfficiency(rune, true, { ...SWOP_EFFICIENCY_WEIGHTS, 1: 0 }).current;
  assert.ok(Math.abs(noFlat - (expected - ((375 * 0.5) / 1875 / 2.8) * 100)) < 1e-6);
  const fullFlat = runeEfficiency(rune, true, { ...SWOP_EFFICIENCY_WEIGHTS, 1: 1 }).current;
  assert.ok(Math.abs(fullFlat - (expected + ((375 * 0.5) / 1875 / 2.8) * 100)) < 1e-6);
  // 未升到 +12 的效率上限（+9 → 還有 1 次強化 → +0.2/2.8*100）
  const low = runeEfficiency({ ...rune, level: 9 }, true);
  assert.ok(Math.abs(low.max - (low.current + (0.2 / 2.8) * 100)) < 1e-6);
  // 主屬性比例只看星級（5★ 速度主屬 = 39/42），不看主屬實際數值
  const five = runeEfficiency({ ...rune, grade: 5, level: 15, main: { t: 8, v: 1 }, subs: [], prefix: { t: 0, v: 0 } }, true).current;
  assert.ok(Math.abs(five - ((39 / 42) / 2.8) * 100) < 1e-6);
  // 權重正規化：補齊預設、限制 0~3
  const w = normalizeEfficiencyWeights({ 1: 5, 8: "1.5" });
  assert.equal(w[1], 3);
  assert.equal(w[8], 1.5);
  assert.equal(w[2], 1);
  assert.equal(w[3], 0.5);
  // 切換全站啟用權重後，未指定權重的呼叫會跟著變
  const prev = getActiveEfficiencyWeights();
  try {
    setActiveEfficiencyWeights({ ...SWOP_EFFICIENCY_WEIGHTS, 1: 0 });
    assert.ok(Math.abs(runeEfficiency(rune, true).current - noFlat) < 1e-6);
  } finally {
    setActiveEfficiencyWeights(prev);
  }
});

check("精煉石素材：解析一般 / 無形 / 遠古磨石並合併數量", () => {
  const raw = {
    unit_list: [],
    runes: [{
      rune_id: 1, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15,
      pri_eff: [3, 160], prefix_eff: [0, 0], sec_eff: [],
    }],
    rune_craft_item_list: [
      { craft_type: 2, craft_type_id: 210805, amount: 4 }, // 一般：set 21 / 速度 / 傳說
      { craft_type: 2, craft_type_id: 210805, amount: 2 }, // 同種合併
      { craft_type: 4, craft_type_id: 990305, amount: 8 }, // 無形：固定攻擊 / 傳說
      { craft_type: 6, craft_type_id: 10214, amount: 5 },  // 遠古：set 1 / 體力% / 英雄 (14 - 10)
      { craft_type: 1, craft_type_id: 210905, amount: 9 }, // 寶石，不列入磨石
    ],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "stones.json");
  assert.equal(p.error, undefined, p.error);
  const list = p.account.grindstones;
  assert.equal(list.length, 3);
  const normal = list.find((g) => !g.ancient && !g.immemorial);
  assert.deepEqual(
    { set: normal.set, stat: normal.stat, grade: normal.grade, amount: normal.amount },
    { set: 21, stat: 8, grade: 5, amount: 6 },
  );
  const immemorial = list.find((g) => g.immemorial);
  assert.deepEqual(
    { set: immemorial.set, stat: immemorial.stat, grade: immemorial.grade, ancient: immemorial.ancient },
    { set: 99, stat: 3, grade: 5, ancient: false },
  );
  const ancient = list.find((g) => g.ancient);
  assert.deepEqual(
    { set: ancient.set, stat: ancient.stat, grade: ancient.grade, amount: ancient.amount },
    { set: 1, stat: 2, grade: 4, amount: 5 },
  );
});

check("精魔石素材：解析一般 / 無形 / 遠古寶石並合併數量", () => {
  const raw = {
    unit_list: [],
    runes: [{
      rune_id: 1, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15,
      pri_eff: [3, 160], prefix_eff: [0, 0], sec_eff: [],
    }],
    rune_craft_item_list: [
      { craft_type: 1, craft_type_id: 210905, amount: 3 }, // 一般：set 21 / 暴擊率 / 傳說
      { craft_type: 1, craft_type_id: 210905, amount: 2 }, // 同種合併
      { craft_type: 3, craft_type_id: 990305, amount: 8 }, // 無形：固定攻擊 / 傳說
      { craft_type: 5, craft_type_id: 10114, amount: 5 },  // 遠古：set 1 / 固定體力 / 英雄
      { craft_type: 2, craft_type_id: 210805, amount: 9 }, // 磨石，不列入寶石
    ],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "gems.json");
  assert.equal(p.error, undefined, p.error);
  const list = p.account.gems;
  assert.equal(list.length, 3);
  const normal = list.find((g) => !g.ancient && !g.immemorial);
  assert.deepEqual(
    { set: normal.set, stat: normal.stat, grade: normal.grade, amount: normal.amount },
    { set: 21, stat: 9, grade: 5, amount: 5 },
  );
  const immemorial = list.find((g) => g.immemorial);
  assert.deepEqual(
    { set: immemorial.set, stat: immemorial.stat, grade: immemorial.grade, ancient: immemorial.ancient },
    { set: 99, stat: 3, grade: 5, ancient: false },
  );
  const ancient = list.find((g) => g.ancient);
  assert.deepEqual(
    { set: ancient.set, stat: ancient.stat, grade: ancient.grade, amount: ancient.amount },
    { set: 1, stat: 1, grade: 4, amount: 5 },
  );
});

check("持有磨石：只列出真的能精煉到目標分數的符文", () => {
  const rune = {
    id: 777, set: 11, slot: 4, grade: 6, level: 15,
    main: { t: 10, v: 80 },
    prefix: { t: 9, v: 6 },
    subs: [
      { t: 6, v: 20, g: 9, gem: 0 },
      { t: 8, v: 10, g: 5, gem: 0 },
      { t: 2, v: 11, g: 9, gem: 0 },
      { t: 4, v: 14, g: 8, gem: 0 },
    ],
    occupied: 0, ancient: false, locked: false, eff: 0, effMax: 100,
  };
  const target = analyzeRune(rune, "score");
  assert.equal(target.gameScore, 248);
  // 沒有限制素材時，用傳說上限可以補 1% 攻擊到 250。
  assert.ok(planScore(target, 250).length > 0);

  const heroAtk = { set: 11, stat: 4, grade: 4, ancient: false, immemorial: false, amount: 3 };
  const legendAtk = { set: 11, stat: 4, grade: 5, ancient: false, immemorial: false, amount: 2 };
  const immemorialAtk = { set: 99, stat: 4, grade: 5, ancient: false, immemorial: true, amount: 2 };
  assert.equal(planWithStock(target, 250, [heroAtk]).reachable, false, "英雄磨石最大 7，補不到 8 以上");
  assert.equal(planWithStock(target, 250, [legendAtk]).reachable, true, "傳說磨石可以補到 10");
  assert.equal(planWithStock(target, 250, [immemorialAtk]).reachable, true, "無形磨石可用在任何一般套裝");
  assert.equal(maxScoreWithStock(target, [heroAtk]), 248, "英雄磨石無法再提升");
  assert.equal(maxScoreWithStock(target, [legendAtk]), 253, "傳說攻擊% 可把分數推到 253");
  assert.equal(maxScoreWithStock(target, [immemorialAtk]), 253, "無形傳說石同樣可到 253");

  const mats = planMaterials(target.rune, planWithStock(target, 250, [legendAtk]).plan, [legendAtk]);
  assert.equal(mats.ok, true);
  assert.equal(mats.rows[0].stone.grade, 5);

  // 遠古符文只能用遠古磨石；一般磨石不能用。
  const ancientRune = { ...rune, ancient: true };
  assert.equal(matchingGrindstones(ancientRune, 2, 12, [{ ...legendAtk, stat: 2 }]).length, 0);
  const ancientStone = { set: 11, stat: 2, grade: 5, ancient: true, immemorial: false, amount: 1 };
  assert.equal(matchingGrindstones(ancientRune, 2, 12, [ancientStone]).length, 1);
  assert.equal(grindMax(2, false), 10);
  assert.equal(grindMax(2, true), 12);
  assert.equal(grindStoneMax(2, 5, true), 12);
});

check("固定體力/攻擊/防禦主屬性會計入面板與符文價值", () => {
  const mk = (id, t, v) => ({
    rune_id: id, slot_no: 2, set_id: 1, class: 6, rank: 5, upgrade_curr: 15,
    pri_eff: [t, v], prefix_eff: [0, 0], sec_eff: [],
  });
  const raw = {
    unit_list: [],
    runes: [mk(9201, 1, 2448), mk(9203, 3, 160), mk(9205, 5, 160)],
    building_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "flat.json");
  assert.equal(p.error, undefined, p.error);
  const a = emptyAccum();
  for (const r of p.account.runes) addRuneToAccum(a, r, true);
  assert.equal(a.flatHp, 2448, "固定體力主屬性未計入");
  assert.equal(a.flatAtk, 160, "固定攻擊主屬性未計入");
  assert.equal(a.flatDef, 160, "固定防禦主屬性未計入");
  const w = { hp: 1, atk: 1, def: 1, spd: 1, cr: 1, cd: 1, res: 1, acc: 1 };
  for (const r of p.account.runes) {
    assert.ok(runeValue(r, w) > 0, `主屬性 type ${r.main.t} 沒有被計分`);
  }
});

check("主屬性『固定防禦』能找到固定值主屬性符文，並計入 DEF", () => {
  const mk = (id, slot, set, mainT, mainV, spd) => ({
    rune_id: id, slot_no: slot, set_id: set, class: 6, rank: 5, upgrade_curr: 15,
    pri_eff: [mainT, mainV], prefix_eff: [0, 0],
    sec_eff: spd ? [[8, spd, 0, 0]] : [],
  });
  const raw = {
    unit_list: [],
    runes: [
      mk(9301, 1, 4, 3, 160, 10),
      mk(9302, 2, 15, 8, 42, 10),
      mk(9303, 3, 1, 5, 160, 10),
      mk(9304, 4, 6, 2, 63, 10),
      mk(9305, 5, 7, 1, 2448, 10),
      mk(9306, 6, 17, 5, 160, 34),
      mk(9307, 6, 18, 6, 63, 20),
    ],
    building_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "flat-opt.json");
  assert.equal(p.error, undefined, p.error);
  const bonus = {
    towerSpd: 0, towerAtk: 0, towerHp: 0, towerDef: 0,
    guildAtk: 0, guildHp: 0, guildDef: 0, guildCd: 0,
    leadSpd: 0, buffSpd: 0, useGuild: false, useElementTower: false, grind: true,
  };
  const res = optimize({
    base: { hp: 10000, atk: 700, def: 700, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 },
    runes: p.account.runes,
    required: [], min: { spd: 200 }, max: {},     bonus, pool: 18, allowEquipped: true, targetUnit: 0, rta: false,
    maxNodes: 100_000, mainFilters: { 6: 5 },
  });
  const builds = buildsOf(res, p.account.runes);
  assert.ok(builds.length > 0, "固定防禦主屬性應能找到組合");
  assert.ok(builds.every((b) => b.runes[5]?.main.t === 5), "6 號位應全部是固定防禦");
  const fastest = builds.reduce((a, b) => (b.stats.spd > a.stats.spd ? b : a));
  assert.equal(fastest.stats.spd, 226, "最高速應為 226");
  assert.equal(fastest.stats.def, 1020, "固定防禦 +160 與 +160 應計入 DEF");
  assert.ok(builds.some((b) => b.runes[5]?.id === 9306), "應用到固定防禦 +160 / 34 速的符文");
});

check("rune_id 超過 32 位元（SWEX 64-bit）時仍能還原符文", () => {
  // 真實 SWEX 的 rune_id 是 64 位元等級的大數字（例如 1970289973248001），
  // 若把 id 直接塞進 Int32Array 會溢位成負數，導致畫面上每顆符文都變「未裝備」。
  const OFF = 1_970_289_973_148_000;
  const mk = (id, slot, set, mainT, mainV, spd) => ({
    rune_id: id + OFF, slot_no: slot, set_id: set, class: 6, rank: 5, upgrade_curr: 15,
    pri_eff: [mainT, mainV], prefix_eff: [0, 0],
    sec_eff: spd ? [[8, spd, 0, 0]] : [],
  });
  const raw = {
    unit_list: [],
    runes: [
      mk(9301, 1, 4, 3, 160, 10),
      mk(9302, 2, 15, 8, 42, 10),
      mk(9303, 3, 1, 5, 160, 10),
      mk(9304, 4, 6, 2, 63, 10),
      mk(9305, 5, 7, 1, 2448, 10),
      mk(9306, 6, 17, 5, 160, 34),
    ],
    building_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "big-id.json");
  assert.equal(p.error, undefined, p.error);
  const res = optimize({
    base: { hp: 10000, atk: 700, def: 700, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 },
    runes: p.account.runes,
    required: [], min: {}, max: {}, pool: 18, allowEquipped: true, targetUnit: 0, rta: false,
    maxNodes: 100_000,
    bonus: {
      towerSpd: 0, towerAtk: 0, towerHp: 0, towerDef: 0,
      guildAtk: 0, guildHp: 0, guildDef: 0, guildCd: 0,
      leadSpd: 0, buffSpd: 0, useGuild: false, useElementTower: false, grind: true,
    },
  });
  assert.ok(res.count > 0, "大 rune_id 帳號應能找到組合");
  const b = buildsOf(res, p.account.runes, false, 1)[0];
  assert.equal(b.runes.filter(Boolean).length, 6, "6 顆符文應全部還原");
  assert.ok(b.runes.every((r) => r && r.id > OFF), "還原後的符文 id 不對");
  assert.equal(Object.values(b.sets).reduce((x, y) => x + y, 0), 6, "套裝件數應合計 6");
});

/* ── 4. 一鍵配符 ─────────────────────────────── */
console.log("\n[4] 一鍵配符（迅速 ×4 + 意志 ×2，目標 Tick 5）");
const velajuel = MONSTERS.find((m) => m.id === 17012);
assert.ok(velajuel, "找不到 Velajuel");
const base = baseStats(velajuel, 6, 40);
const bonus = bonusFromBuildings(account.buildings, { leadSpd: 28 });
const req = {
  base,
  runes: account.runes,
  required: [{ set: 3, count: 4 }, { set: 15, count: 2 }],
  min: { spd: 286 },
  max: {},
    bonus,
  pool: 18,
  allowEquipped: true,
  targetUnit: 0,
  rta: false,
  maxNodes: 3_500_000,
};

const t0 = performance.now();
const result = optimize(req);
const elapsed = Math.round(performance.now() - t0);
const resultBuilds = buildsOf(result, account.runes, false, 20);

check("找到至少一組配裝", () => {
  assert.ok(result.count > 0, "沒有任何結果");
});
for (const [i, b] of resultBuilds.entries()) {
  check(`第 ${i + 1} 組：速度 ${b.stats.spd} / Tick ${b.stats.tick}、套裝符合`, () => {
    assert.ok(b.stats.spd >= 286, `速度只有 ${b.stats.spd}`);
    assert.ok(b.stats.tick <= 5, `Tick 為 ${b.stats.tick}`);
    assert.equal(b.runes.filter(Boolean).length, 6);
    assert.ok((b.sets[3] ?? 0) >= 4, "迅速不足 4 件");
    assert.ok((b.sets[15] ?? 0) >= 2, "意志不足 2 件");
    const slots = b.runes.filter(Boolean).map((r) => r.slot).sort();
    assert.deepEqual(slots, [1, 2, 3, 4, 5, 6], "位置重複或缺漏");
  });
}
console.log(`  · 共 ${result.count.toLocaleString()} 組 · 候選符文 ${result.candidates} 顆 · 節點 ${result.nodes.toLocaleString()} · ${elapsed} ms${result.truncated ? "（已達節點上限）" : ""}`);
console.log("  · 前三名：");
for (const [i, b] of resultBuilds.slice(0, 3).entries()) {
  console.log(`      ${i + 1}. ${b.stats.spd} 速 / Tick ${b.stats.tick} / HP ${b.stats.hp} / EHP ${b.stats.ehp} / 效率 ${b.eff.toFixed(1)}%`);
}

check("速度上界不低於實際最佳解", () => {
  const bound = maxSpeedBound(req);
  assert.ok(bound.speed >= resultBuilds[0].stats.spd, `上界 ${bound.speed} < 實際 ${resultBuilds[0].stats.spd}`);
  assert.ok(bound.speed < speedForTick(3), `上界 ${bound.speed} 不合理（超過 Tick 3）`);
});

check("數值上限：配出來的速度 / 體力不超過上限", () => {
  const capped = optimize({
    ...req,
    required: [],
    min: {},
    max: { spd: 280, hp: 32000 },
    pool: 18,
    maxNodes: 500_000,
  });
  assert.ok(capped.count > 0, "加上限後沒有任何結果");
  for (const b of buildsOf(capped, account.runes, false, 20)) {
    assert.ok(b.stats.spd <= 280, `速度 ${b.stats.spd} 超過上限 280`);
    assert.ok(b.stats.hp <= 32000, `體力 ${b.stats.hp} 超過上限 32000`);
  }
});
check("允許破套：只強制主套 4 件", () => {
  const relaxed = optimize({
    ...req,
    required: [{ set: 13, count: 4 }, { set: 15, count: 2 }],
    relaxSub: true,
    min: { spd: 286 },
  });
  assert.ok(relaxed.count > 0, "破套模式沒有任何結果");
  for (const b of buildsOf(relaxed, account.runes, false, 50)) {
    assert.ok((b.sets[13] ?? 0) >= 4, "暴走不足 4 件");
    assert.ok(b.stats.spd >= 286);
  }
});
check("3×2 件套（祝福 + 刀刃 + 意志）", () => {
  const tri = optimize({
    ...req,
    required: [{ set: 1, count: 2 }, { set: 4, count: 2 }, { set: 15, count: 2 }],
    min: {},
  });
  assert.ok(tri.count > 0, "3×2 件套沒有任何結果");
  for (const b of buildsOf(tri, account.runes, false, 50)) {
    assert.ok((b.sets[1] ?? 0) >= 2, "祝福不足 2 件");
    assert.ok((b.sets[4] ?? 0) >= 2, "刀刃不足 2 件");
    assert.ok((b.sets[15] ?? 0) >= 2, "意志不足 2 件");
    assert.equal(Object.values(b.sets).reduce((s, c) => s + c, 0), 6);
  }
});

/* ── 4c. 3×2 套裝與預設隊回推 ─────────────────── */
console.log("\n[4c] 3×2 套裝與預設隊回推");

const deckBonus = {
  towerSpd: 0, towerAtk: 0, towerHp: 0, towerDef: 0,
  guildAtk: 0, guildHp: 0, guildDef: 0, guildCd: 0,
  leadSpd: 0, buffSpd: 0, useGuild: false, useElementTower: false, grind: true,
};
const deckBase = { hp: 10000, atk: 700, def: 700, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };

/** 用 SWEX 格式建立測試符文（id, 位置, 套裝, 主屬性 type, 主屬性值） */
const deckRunes = (specs) => {
  const raw = {
    unit_list: [],
    runes: specs.map(([id, slot, set, mainT, mainV]) => ({
      rune_id: id, slot_no: slot, set_id: set, class: 6, rank: 5, upgrade_curr: 15,
      pri_eff: [mainT, mainV], prefix_eff: [0, 0], sec_eff: [],
    })),
    building_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "deck-setup.json");
  assert.equal(p.error, undefined, p.error);
  return p.account.runes;
};

check("normalizeRequiredSets：重複套裝會合併件數", () => {
  const merged = normalizeRequiredSets([
    { set: 15, count: 2 }, { set: 15, count: 2 }, { set: 16, count: 2 },
    { set: 0, count: 4 }, { set: 3, count: 0 },
  ]).sort((a, b) => a.set - b.set);
  assert.deepEqual(merged, [{ set: 15, count: 4 }, { set: 16, count: 2 }]);
});

check("同一套裝 3×2（意志 ×3）可組成 6 件", () => {
  const runes = deckRunes([1, 2, 3, 4, 5, 6].map((slot, i) => [
    9610 + i, slot, 15, slot === 2 ? 8 : 1, slot === 2 ? 42 : 500,
  ]));
  const res = optimize({
    base: deckBase, runes,
    required: [{ set: 15, count: 2 }, { set: 15, count: 2 }, { set: 15, count: 2 }],
    min: {}, max: {}, bonus: deckBonus,
    pool: 18, allowEquipped: true, targetUnit: 0, rta: false, maxNodes: 100_000,
  });
  assert.ok(res.count > 0, "意志 ×3 沒有任何結果");
  assert.equal(buildsOf(res, runes, false, 1)[0].sets[15], 6, "意志應為 6 件");
});

check("預設隊回推：保護 ×4 + 意志 ×2 → 3×2 套裝", () => {
  const runes = deckRunes([
    [9701, 1, 16, 1, 2448],
    [9702, 2, 16, 8, 42],
    [9703, 3, 16, 1, 2448],
    [9704, 4, 16, 2, 63],
    [9705, 5, 15, 1, 2448],
    [9706, 6, 15, 2, 63],
  ]);
  const stats = statsForRunes(deckBase, runes, deckBonus, false, true);
  const setup = deckSetupFromRunes(runes, stats);
  assert.equal(setup.set4, 0, "保護是 2 件套，不應變成 4 件套");
  assert.deepEqual([setup.set2, setup.set2b, setup.set2c], [16, 16, 15], "應帶入保護、保護、意志");
  assert.deepEqual(setup.mains, { 2: 8, 4: 2, 6: 2 }, "2/4/6 主屬性回推錯誤");
  assert.equal(setup.min.hp, Math.floor(stats.hp), "HP 下限應等於目前實戰 HP");
  assert.equal(setup.min.res, Math.round(stats.res), "抵抗下限應等於目前抗性");
  assert.equal(setup.min.spd, undefined, "速度不應寫進數值下限");
});

check("預設隊回推：4 件套 + 2 件套", () => {
  const runes = deckRunes([
    [9711, 1, 3, 1, 2448],
    [9712, 2, 3, 8, 42],
    [9713, 3, 3, 1, 2448],
    [9714, 4, 3, 2, 63],
    [9715, 5, 15, 1, 2448],
    [9716, 6, 15, 2, 63],
  ]);
  const stats = statsForRunes(deckBase, runes, deckBonus, false, true);
  const setup = deckSetupFromRunes(runes, stats);
  assert.equal(setup.set4, 3, "應回推迅速 4 件套");
  assert.equal(setup.set2, 15, "應回推意志 2 件套");
  assert.equal(setup.set2b, 0);
  assert.equal(setup.set2c, 0);
});

check("預設隊回推：6 件同套裝 → 3×2 同套裝", () => {
  const runes = deckRunes([1, 2, 3, 4, 5, 6].map((slot, i) => [
    9721 + i, slot, 15, slot === 2 ? 8 : 1, slot === 2 ? 42 : 500,
  ]));
  const stats = statsForRunes(deckBase, runes, deckBonus, false, true);
  const setup = deckSetupFromRunes(runes, stats);
  assert.equal(setup.set4, 0);
  assert.deepEqual([setup.set2, setup.set2b, setup.set2c], [15, 15, 15]);
});

check("預設隊回推的下限可以用來重新配符", () => {
  const runes = deckRunes([
    [9731, 1, 16, 1, 2448],
    [9732, 2, 16, 8, 42],
    [9733, 3, 16, 1, 2448],
    [9734, 4, 16, 2, 63],
    [9735, 5, 15, 1, 2448],
    [9736, 6, 15, 2, 63],
  ]);
  const stats = statsForRunes(deckBase, runes, deckBonus, false, true);
  const setup = deckSetupFromRunes(runes, stats);
  const res = optimize({
    base: deckBase, runes,
    required: [
      { set: setup.set2, count: 2 },
      { set: setup.set2b, count: 2 },
      { set: setup.set2c, count: 2 },
    ],
    min: setup.min, max: {}, bonus: deckBonus, mainFilters: setup.mains,
    pool: 18, allowEquipped: true, targetUnit: 0, rta: false, maxNodes: 100_000,
  });
  assert.ok(res.count > 0, "依回推下限重新配符沒有任何結果");
  const b = buildsOf(res, runes, false, 1)[0];
  assert.ok(b.stats.hp >= setup.min.hp, "HP 低於目前");
  assert.ok(b.stats.res >= setup.min.res, "抵抗低於目前");
  assert.equal(b.sets[16], 4);
  assert.equal(b.sets[15], 2);
});

check("無形符文補足缺少的套裝", () => {
  const mk = (id, slot, set, mainT, mainV, spd) => ({
    rune_id: id, slot_no: slot, set_id: set, class: 6, rank: 5, upgrade_curr: 15,
    pri_eff: [mainT, mainV], prefix_eff: [0, 0],
    sec_eff: spd ? [[8, spd, 0, 0]] : [],
  });
  const raw = {
    unit_list: [],
    runes: [
      mk(9401, 1, 5, 3, 160, 10),
      mk(9402, 2, 5, 8, 42, 10),
      mk(9403, 3, 5, 5, 160, 10),
      mk(9404, 4, 4, 2, 63, 10),
      mk(9405, 5, 4, 1, 2448, 10),
      mk(9406, 6, 25, 6, 63, 10),
    ],
    building_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "intangible.json");
  assert.equal(p.error, undefined, p.error);
  const bonus0 = {
    towerSpd: 0, towerAtk: 0, towerHp: 0, towerDef: 0,
    guildAtk: 0, guildHp: 0, guildDef: 0, guildCd: 0,
    leadSpd: 0, buffSpd: 0, useGuild: false, useElementTower: false, grind: true,
  };
  const opts = {
    base: { hp: 10000, atk: 700, def: 700, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 },
    runes: p.account.runes,
    required: [{ set: 5, count: 4 }, { set: 4, count: 2 }],
    min: {}, max: {}, bonus: bonus0,
    pool: 18, allowEquipped: true, targetUnit: 0, rta: false, maxNodes: 100_000,
  };
  const withInt = optimize({ ...opts, intangible: true });
  assert.ok(withInt.count > 0, "有無形時應能組成 4+2");
  const withIntBuilds = buildsOf(withInt, p.account.runes, false, 5);
  assert.equal(withIntBuilds[0].sets[5], 4, "無形沒有補足憤怒套裝");
  assert.equal(withIntBuilds[0].sets[4], 2);
  assert.equal(withIntBuilds[0].stats.cd, 90, "憤怒 +40 暴傷未套用");
  assert.equal(withIntBuilds[0].stats.cr, 27, "刀刃 +12 暴率未套用");
  const without = optimize({ ...opts, intangible: false });
  assert.equal(without.count, 0, "沒有無形時不應能組成 4+2");
});

check("無形符文在一般 / RTA 數值也會補齊套裝效果", () => {
  const mk = (id, slot, set) => ({
    id, set, slot, grade: 6, level: 15,
    main: { t: 1, v: 2448 }, prefix: { t: 0, v: 0 }, subs: [], occupied: 0,
    ancient: false, locked: false, eff: 0, effMax: 100,
  });
  const base = { hp: 10000, atk: 700, def: 700, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
  const bonus = defaultBonus({ towerSpd: 0 });

  // 3 迅速 + 1 無形 + 2 守護 → 迅速 4 件（速度 +25%）、守護 2 件（防禦 +15%）
  const swift = [mk(9001, 1, 3), mk(9002, 2, 3), mk(9003, 3, 3), mk(9004, 4, 25), mk(9005, 5, 2), mk(9006, 6, 2)];
  const s = statsForRunes(base, swift, bonus);
  assert.equal(s.spd, 125, "3 迅速 + 無形應套用速度 +25%");
  assert.equal(s.def, 805, "守護 2 件應套用防禦 +15%");
  assert.equal(effectiveSetCounts({ 3: 3, 25: 1 })[3], 4, "顯示用件數要補成 4 件");
  assert.equal(effectiveSetCounts({ 3: 3, 25: 1 })[25], undefined, "用掉的無形不應留在顯示件數");

  // 1 刀刃 + 1 無形 → 刀刃 2 件（暴率 +12%）
  const blade = [mk(9011, 1, 4), mk(9012, 2, 25), mk(9013, 3, 2), mk(9014, 4, 2), mk(9015, 5, 2), mk(9016, 6, 2)];
  assert.equal(statsForRunes(base, blade, bonus).cr, 27, "刀刃 1 件 + 無形應套用暴率 +12%");

  // 沒能湊成整組時，無形不應該亂補（2 迅速 + 1 無形 = 3 件，沒有加成）
  const short = [mk(9021, 1, 3), mk(9022, 2, 3), mk(9023, 3, 25), mk(9024, 4, 2), mk(9025, 5, 2), mk(9026, 6, 2)];
  assert.equal(statsForRunes(base, short, bonus).spd, 100, "只有 3 件迅速時不應有速度加成");

  // RTA 使用同一套計算
  assert.equal(rtaStats(base, swift, [], 0, false).spd, 125, "RTA 也應套用無形補齊的迅速套裝");
});

check("主屬性篩選（#4 HP%、#6 攻擊%）", () => {
  const filtered = optimize({
    ...req,
    required: [],
    min: { spd: 180 },
    mainFilters: { 4: 2, 6: 4 },
  });
  assert.ok(filtered.count > 0, "主屬性篩選後沒有任何結果");
  for (const b of buildsOf(filtered, account.runes, false, 50)) {
    assert.equal(b.runes[3].main.t, 2, "#4 不是 HP% 主屬性");
    assert.equal(b.runes[5].main.t, 4, "#6 不是攻擊%主屬性");
    assert.ok(b.stats.spd >= 180);
  }
});

/* ── 4b. Focus 焦點屬性 ───────────────────────── */
console.log("\n[4b] Focus 焦點屬性加權");
const { normalizeFocus, focusFitOf, FOCUS_LIMIT } = engine;

check("normalizeFocus：最多 5 組、去重、比重限制 1~10", () => {
  assert.equal(FOCUS_LIMIT, 5);
  const list = normalizeFocus([
    { key: "hp", weight: 99 },
    { key: "hp", weight: 3 },
    { key: "atk", weight: 0 },
    { key: "def", weight: 5 },
    { key: "spd", weight: 6 },
    { key: "cr", weight: 7 },
    { key: "cd", weight: 8 },
    { key: "res", weight: 9 },
  ]);
  assert.equal(list.length, 5, "沒有裁切成 5 組");
  assert.deepEqual(list.map((f) => f.key), ["hp", "atk", "def", "spd", "cr"]);
  assert.equal(list[0].weight, 10, "比重沒有上限 10");
  assert.equal(list[1].weight, 1, "比重沒有下限 1");
});

check("focusFitOf：依比重加權（HP 100%、SPD 50% → 75%）", () => {
  const stats = { hp: 40000, atk: 0, def: 0, spd: 140, cr: 0, cd: 0, res: 0, acc: 0 };
  const fit = focusFitOf(stats, [{ key: "hp", weight: 5 }, { key: "spd", weight: 5 }]);
  assert.equal(Math.round(fit), 75);
  assert.equal(focusFitOf(stats, []), 0);
});

check("焦點權重會把高 HP 符文排到高速度符文前面", () => {
  const w = { hp: 0.15, atk: 0.15, def: 0.15, spd: 0.3, cr: 0.15, cd: 0.1, res: 0.1, acc: 0.15 };
  const mk = (id, subs) => ({
    id, set: 1, slot: 1, grade: 6, level: 15,
    main: { t: 3, v: 160 }, prefix: { t: 0, v: 0 }, subs,
    occupied: 0, ancient: false, locked: false, eff: 60, effMax: 100,
  });
  const speedRune = mk(1, [{ t: 8, v: 25, g: 0, gem: 0 }]);
  const hpRune = mk(2, [{ t: 2, v: 40, g: 0, gem: 0 }]);
  assert.ok(runeValue(speedRune, w) > runeValue(hpRune, w), "未加焦點時應以速度優先");
  const focus = new Map([["hp", 10]]);
  assert.ok(runeValue(hpRune, w, focus) > runeValue(speedRune, w, focus), "焦點 HP 沒有提高 HP 符文排序");
});

const focusedRun = optimize({
  ...req,
  min: { spd: 286 },
    focus: [{ key: "hp", weight: 10 }, { key: "spd", weight: 8 }],
});
check("Focus 套用到配符：仍符合速度條件，且附上焦點契合度", () => {
  assert.ok(focusedRun.count > 0, "加上 Focus 後沒有任何結果");
  const builds = buildsOf(focusedRun, account.runes, false, 50);
  for (const b of builds) {
    assert.ok(b.stats.spd >= 286, `速度只有 ${b.stats.spd}`);
    assert.ok(typeof b.focusFit === "number", "缺少 focusFit");
    assert.ok(b.focusFit >= 0 && b.focusFit <= 100, `focusFit 超出範圍：${b.focusFit}`);
  }
  for (let i = 1; i < builds.length; i++) {
    assert.ok(builds[i - 1].score >= builds[i].score, "結果沒有依分數排序");
  }
});
console.log(`  · 無 Focus 第一名：${resultBuilds[0].stats.spd} 速 / HP ${resultBuilds[0].stats.hp} / 焦點契合 ${Math.round(focusFitOf(resultBuilds[0].stats, [{ key: "hp", weight: 10 }, { key: "spd", weight: 8 }]))}%`);
console.log(`  · 有 Focus 第一名：${buildsOf(focusedRun, account.runes, false, 1)[0].stats.spd} 速 / HP ${buildsOf(focusedRun, account.runes, false, 1)[0].stats.hp} / 焦點契合 ${Math.round(buildsOf(focusedRun, account.runes, false, 1)[0].focusFit)}%`);

/* ── 5. 出手順序 ─────────────────────────────── */
console.log("\n[5] 出手順序模擬");
check("286 速比 285 速先出手", () => {
  const order = simulateOrder([
    { id: "fast", name: "286", spd: 286 },
    { id: "slow", name: "285", spd: 285 },
  ], 4);
  assert.equal(order[0].id, "fast");
  assert.equal(order[0].tick, 5);
  assert.equal(order.find((o) => o.id === "slow").tick, 6);
});

/* ── 6. 技能傷害估算 ─────────────────────────── */
console.log("\n[6] 技能傷害估算");
const skillData = JSON.parse(await fs.readFile(path.join(ROOT, "public/data/skills.json"), "utf8"));
check("技能資料涵蓋全部魔靈，且能列出風 Ciri 的技能", () => {
  const missing = MONSTERS.filter((m) => !skillData.monsters[String(m.id)]);
  assert.equal(missing.length, 0, `缺少 ${missing.length} 隻魔靈的技能對應`);
  const ciri = skillsForMonster(skillData, 29313);
  assert.ok(ciri.length >= 3, `風 Ciri 只有 ${ciri.length} 個技能`);
  assert.deepEqual(ciri.slice(0, 3).map((s) => s.slot), [1, 2, 3]);
  assert.equal(ciri[0].n, "Slash");
});
const dmgStats = { hp: 30000, atk: 2000, def: 800, spd: 200, cr: 100, cd: 150, res: 0, acc: 0, ehp: 0, tick: 1 };
const dmgBase = {
  crit: "normal", skillUps: false, enemyDef: 800, enemyMaxHp: 30000, enemyHpPct: 100,
  enemySpd: 100, selfHpPct: 100, atkBuff: 0, leadAtk: 0, defBreak: false, brand: false,
  ignoreDef: false, aliveEnemies: 1, alliesAlive: 4,
};
const mkSkill = (over = {}) => ({
  id: 1, n: "Test", slot: 1, hits: 2, aoe: false, passive: false, cool: 0, max: 5,
  f: "3.6*{ATK}", raw: "", sc: ["ATK"], up: 25, e: [], d: "", ...over,
});
const mit800 = 1000 / (1140 + 3.5 * 800);

check("倍率公式 + 防禦減傷 + 段數", () => {
  const r = computeSkillDamage(dmgStats, mkSkill(), dmgBase);
  assert.equal(r.perHit, Math.floor(2000 * 3.6 * mit800));
  assert.equal(r.total, Math.floor(2000 * 3.6 * mit800) * 2);
  assert.ok(Math.abs(r.mitigation - mit800) < 1e-9);
});

check("暴擊 / 平均 / 技能升級 / ATK Buff", () => {
  const crit = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, crit: "crit" });
  assert.equal(crit.perHit, Math.floor(2000 * 3.6 * 2.5 * mit800));
  const avg = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, crit: "average" });
  assert.equal(avg.perHit, Math.floor(2000 * 3.6 * 2.5 * mit800), "CR 100% 時平均應等於必暴");
  const up = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, skillUps: true });
  assert.equal(up.perHit, Math.floor(2000 * 3.6 * 1.25 * mit800));
  const buff = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, atkBuff: 50, leadAtk: 25 });
  assert.equal(buff.perHit, Math.floor(2000 * 1.75 * 3.6 * mit800));
});

check("滿技與暴擊為相加（與 SWOP 相同）", () => {
  // SWOP：DMG = 基礎 × (暴擊係數 + 滿技%)；不是相乘
  const r = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, crit: "crit", skillUps: true });
  assert.equal(r.perHit, Math.floor(2000 * 3.6 * (2.5 + 0.25) * mit800));
});

check("無視防禦 / 破防 / 烙印", () => {
  const ig = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, ignoreDef: true });
  assert.equal(ig.mitigation, 1000 / 1140);
  assert.equal(ig.perHit, Math.floor(2000 * 3.6 * (1000 / 1140)));
  const br = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, defBreak: true });
  const mitBreak = 1000 / (1140 + 3.5 * 800 * 0.3);
  assert.equal(br.perHit, Math.floor(2000 * 3.6 * mitBreak));
  const brand = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, brand: true });
  assert.equal(brand.perHit, Math.floor(2000 * 3.6 * 1.25 * mit800));
});

check("風丑 S3 Amputation Magic：3 段無視防禦（與 SWOP 相同公式）", () => {
  const lushen = skillsForMonster(skillData, 13413);
  const s3 = lushen.find((s) => s.slot === 3);
  assert.equal(s3.n, "Amputation Magic");
  assert.equal(s3.hits, 3);
  assert.ok(s3.e.includes(38), "S3 應標記無視防禦");
  // 對照 SWOP：ATK 2377（含競技場 20% + 屬性塔 21%）、ATK Buff 50%、
  // 暴傷 186%（含競技場 25%）、滿技 30%、無視防禦 → SWOP DMG = 6720/段
  const r = computeSkillDamage(
    { ...dmgStats, atk: 2377, cd: 186 },
    s3,
    { ...dmgBase, crit: "crit", skillUps: true, ignoreDef: true, atkBuff: 50 },
  );
  assert.equal(r.perHit, 6720);
  assert.equal(r.total, 6720 * 3);
});


check("速度 / 目標體力% 公式", () => {
  const spdSkill = mkSkill({ f: "{ATK}*({SPD} + 155)/135", hits: 2 });
  const s = computeSkillDamage(dmgStats, spdSkill, dmgBase);
  assert.equal(s.perHit, Math.floor((2000 * (200 + 155)) / 135 * mit800));
  assert.equal(s.total, Math.floor((2000 * (200 + 155)) / 135 * mit800) * 2);
  const hpSkill = mkSkill({ f: "{ATK}*(4.1 - 1.6*{Target Current HP %})", hits: 1 });
  const h = computeSkillDamage(dmgStats, hpSkill, { ...dmgBase, enemyHpPct: 50 });
  assert.equal(h.perHit, Math.floor(2000 * (4.1 - 1.6 * 0.5) * mit800));
});

check("炸彈：不暴擊、無視防禦", () => {
  const bomb = computeSkillDamage(dmgStats, mkSkill({ f: "4.0*{ATK}", hits: 1, e: [23] }), { ...dmgBase, crit: "crit" });
  assert.equal(bomb.mitigation, 1000 / 1140);
  assert.equal(bomb.perHit, Math.floor(8000 * (1000 / 1140)));
  assert.equal(bomb.total, Math.floor(8000 * (1000 / 1140)));
  assert.equal(bomb.bomb, true);
});

/* ── 7. 神器 ────────────────────────────────────── */
console.log("\n[7] 神器");
check("神器效果 ID 對照與文字", () => {
  assert.ok(artifactSubText({ t: 200, v: 18 }).includes("攻擊力"));
  assert.ok(artifactSubText({ t: 304, v: 4 }).includes("暗屬性"));
  assert.ok(artifactSubText({ t: 218, v: 0.3 }).includes("0.3%"));
  assert.ok(artifactSubText({ t: 410, v: 9 }).includes("技能 3／4"));
  assert.equal(artifactKindText({ type: 1, attr: 2, style: 0 }).includes("火"), true);
  assert.equal(artifactKindText({ type: 2, attr: 0, style: 4 }), "支援型");
  assert.equal(artifactTypeText(2), "類型神器");
});

check("神器自動套用魔靈屬性 / 類型（含無形）", () => {
  const lushen = MONSTERS.find((m) => m.id === 13413); // 風 / 攻擊型
  assert.deepEqual(artifactAutoLabels(lushen), { attribute: "風屬性", archetype: "攻擊型" });
  const mk = (type, attr, style) => ({
    id: 1, type, attr, style, occupied: 0, main: { t: 100, v: 1500 }, subs: [], level: 15, rank: 5, stars: 5, locked: false,
  });
  assert.equal(artifactEligible(mk(1, 3, 0), lushen), true, "風屬性神器可用");
  assert.equal(artifactEligible(mk(1, 2, 0), lushen), false, "火屬性神器不可用");
  assert.equal(artifactEligible(mk(1, 98, 0), lushen), true, "無形屬性神器可用");
  assert.equal(artifactEligible(mk(2, 0, 1), lushen), true, "攻擊型神器可用");
  assert.equal(artifactEligible(mk(2, 0, 2), lushen), false, "防禦型神器不可用");
  assert.equal(artifactEligible(mk(2, 0, 98), lushen), true, "無形類型神器可用");
  assert.equal(artifactKindText(mk(1, 98, 0)), "無形");
  assert.equal(artifactKindText(mk(2, 0, 98)), "無形");
});

check("神器排名：同屬性 + 同主效果（星級不拆組）", () => {
  const mk = (id, stars, mainT, value) => ({
    id, type: 1, attr: 3, style: 0, occupied: 0,
    main: { t: mainT, v: 1500 },
    subs: [{ t: 307, v: value, up: 0, roll: 0 }],
    level: 15, rank: 5, stars, locked: false,
  });
  const a = mk(1, 5, 100, 30);
  const b = mk(2, 5, 100, 20);
  const c = mk(3, 4, 100, 40);
  const d = mk(4, 5, 101, 50);
  const idx = buildRankIndex([], [a, b, c, d]);
  assert.equal(idx.artifacts.get(1).subs[0].rank, 2);
  assert.equal(idx.artifacts.get(1).subs[0].total, 3);
  assert.equal(idx.artifacts.get(2).subs[0].rank, 3);
  assert.equal(idx.artifacts.get(3).subs[0].rank, 1, "不同星級仍同組");
  assert.equal(idx.artifacts.get(3).subs[0].total, 3);
  assert.equal(idx.artifacts.get(4).subs[0].total, 1, "不同主效果不同組");
  assert.equal(artifactPoolKey(a), artifactPoolKey(c));
  assert.notEqual(artifactPoolKey(a), artifactPoolKey(d));
});

check("神器分數：四條滿分 = 200", () => {
  const art = {
    id: 1, type: 1, attr: 3, style: 0, occupied: 0, main: { t: 100, v: 1500 },
    subs: [
      { t: 305, v: 30 }, { t: 306, v: 30 }, { t: 307, v: 30 }, { t: 308, v: 30 },
    ],
    level: 15, rank: 5, stars: 5, locked: false,
  };
  assert.equal(artifactScore(art), 200);
  art.subs = [{ t: 305, v: 15 }];
  assert.equal(artifactScore(art), 25);
});

check("屬性減傷合計：只計剛好 N 種", () => {
  const mk = (subs) => ({
    id: 1, type: 1, attr: 3, style: 0, occupied: 0, main: { t: 100, v: 1500 },
    subs, level: 15, rank: 5, stars: 5, locked: false,
  });
  const five = mk([
    { t: 305, v: 10 }, { t: 306, v: 20 }, { t: 307, v: 30 }, { t: 308, v: 40 }, { t: 309, v: 50 },
  ]);
  assert.equal(artifactReductionSum(five, 1), null, "5 種不會被當成 1 種");
  assert.equal(artifactReductionSum(five, 3), null, "5 種不會被當成 3 種");
  assert.equal(artifactReductionSum(five, 5), 150);
  const three = mk([{ t: 305, v: 10 }, { t: 306, v: 20 }, { t: 307, v: 25 }]);
  assert.equal(artifactReductionSum(three, 2), null, "3 種不會被當成 2 種");
  assert.equal(artifactReductionSum(three, 3), 55);
  assert.equal(artifactReductionSum(three, 4), null);
  const two = mk([{ t: 305, v: 10 }, { t: 306, v: 20 }]);
  assert.equal(artifactReductionSum(two, 2), 30);
  assert.equal(artifactReductionSum(two, 1), null);
});

check("神器主效果：固定體力 / 攻擊 / 防禦", () => {
  const arts = [
    { id: 1, type: 1, attr: 1, style: 0, occupied: 0, main: { t: 100, v: 1500 }, subs: [], level: 15, rank: 5, stars: 5, locked: false },
    { id: 2, type: 2, attr: 0, style: 2, occupied: 0, main: { t: 101, v: 100 }, subs: [], level: 15, rank: 5, stars: 4, locked: false },
  ];
  assert.equal(artifactMainText(arts[0]), "體力 +1,500");
  assert.deepEqual(artifactFlat(arts), { hp: 1500, atk: 100, def: 0 });
});

check("神器副效果：技能暴傷與對屬性傷害", () => {
  const art = {
    id: 1, type: 1, attr: 1, style: 0, occupied: 0, main: { t: 100, v: 1500 },
    subs: [{ t: 402, v: 20 }, { t: 301, v: 5 }, { t: 224, v: 10 }],
    level: 15, rank: 5, stars: 5, locked: false,
  };
  const aoe = { id: 1, n: "x", slot: 3, hits: 1, aoe: true, passive: false, cool: 0, max: 0, f: "{ATK}*2", raw: "", sc: [], up: 0, e: [], d: "" };
  const single = { ...aoe, aoe: false, slot: 1 };
  const a = artifactDamageBonus([art], aoe, 1);
  assert.equal(a.cd, 20, "S3 暴傷 +20");
  assert.equal(a.dmg, 5, "對水屬性 +5");
  assert.equal(a.applied.length, 2);
  const b = artifactDamageBonus([art], single, 0);
  assert.equal(b.cd, 10, "單體技能暴傷 +10；未指定敵方屬性時不計屬性傷害");
  assert.equal(b.dmg, 0);
});

check("神器解析：字串 / 陣列主效果、已裝備合併", () => {
  const raw = {
    unit_list: [{
      unit_id: 501, unit_master_id: 17012, class: 6, unit_level: 40,
      runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
      artifacts: [
        { rid: 7001, occupied_id: 501, type: 1, attribute: 2, unit_style: 0, natural_rank: 5, rank: 5, level: 15, pri_effect: [100, 1500, 15, 0, 0], sec_effects: [[304, 4, 0, 0, 0], [219, 4, 0, 0, 0]] },
        { rid: 7002, occupied_id: 501, type: 2, attribute: 0, unit_style: 2, natural_rank: 4, rank: 5, level: 15, pri_effect: "101 100 15 0 0", sec_effects: [[206, 6, 0, 0, 0]] },
      ],
    }],
    runes: [],
    artifacts: [
      { rid: 7001, occupied_id: 0, type: 1, attribute: 2, natural_rank: 5, rank: 5, level: 15, pri_effect: [100, 1500, 15, 0, 0], sec_effects: [[304, 4, 0, 0, 0]] },
      { rid: 7003, occupied_id: 0, type: 1, attribute: 3, natural_rank: 4, rank: 4, level: 15, pri_effect: [102, 100, 15, 0, 0], sec_effects: [[301, 5, 0, 0, 0]] },
    ],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "artifacts.json");
  assert.equal(p.error, undefined, p.error);
  const arts = p.account.artifacts;
  assert.equal(arts.length, 3);
  assert.deepEqual(p.account.units[0].artifacts, [7001, 7002]);
  const a1 = arts.find((a) => a.id === 7001);
  assert.equal(a1.occupied, 501, "已裝備神器以 unit 內的 owner 為準");
  assert.equal(a1.main.t, 100);
  assert.equal(a1.subs[0].t, 304);
  const a2 = arts.find((a) => a.id === 7002);
  assert.equal(a2.main.t, 101, "pri_effect 字串格式");
  assert.equal(a2.main.v, 100);
  assert.equal(a2.style, 2);
  assert.equal(arts.find((a) => a.id === 7003).occupied, 0);
  assert.ok(p.warnings.some((w) => w.includes("神器")));
});

check("神器主效果計入面板與 EHP", () => {
  const raw = {
    unit_list: [{
      unit_id: 501, unit_master_id: 17012, class: 6, unit_level: 40,
      runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
      artifacts: [
        { rid: 7001, occupied_id: 501, type: 1, attribute: 2, natural_rank: 5, rank: 5, level: 15, pri_effect: [100, 1500, 15, 0, 0], sec_effects: [] },
        { rid: 7002, occupied_id: 501, type: 2, attribute: 0, unit_style: 2, natural_rank: 4, rank: 5, level: 15, pri_effect: [101, 100, 15, 0, 0], sec_effects: [] },
      ],
    }],
    runes: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "artifacts.json");
  const a = p.account;
  const u = a.units[0];
  const monster = MONSTERS.find((m) => m.id === u.master);
  const base = baseStats(monster, u.stars, u.level);
  const arts = u.artifacts.map((id) => a.artifacts.find((x) => x.id === id));
  const runes = u.runes.map((id) => a.runes.find((r) => r.id === id));
  const before = statsForRunes(base, runes, defaultBonus(), false, false, []);
  const after = statsForRunes(base, runes, defaultBonus(), false, false, arts);
  assert.equal(after.hp - before.hp, 1500);
  assert.equal(after.atk - before.atk, 100);
  assert.ok(after.ehp > before.ehp);
});

check("追傷：每個屬性分別無條件捨去後加總", () => {
  const art = {
    id: 9, type: 1, attr: 3, style: 0, occupied: 0, main: { t: 100, v: 1500 },
    subs: [{ t: 218, v: 0.3 }, { t: 219, v: 4 }, { t: 220, v: 4 }, { t: 221, v: 40 }],
    level: 15, rank: 5, stars: 5, locked: false,
  };
  assert.equal(artifactAdditionalDamage({ hp: 40000, atk: 3000, def: 2000, spd: 250 }, [art]), 420);
  // 33333×0.3% = 99.999 → 99（不是先加總再捨去）
  assert.equal(artifactAdditionalDamage({ hp: 33333, atk: 0, def: 0, spd: 0 }, [art]), 99);
});

check("追傷：不吃暴擊與防禦減傷，但會加在每段", () => {
  const art = {
    id: 9, type: 1, attr: 3, style: 0, occupied: 0, main: { t: 100, v: 1500 },
    subs: [{ t: 218, v: 0.3 }, { t: 219, v: 4 }, { t: 220, v: 4 }, { t: 221, v: 40 }],
    level: 15, rank: 5, stars: 5, locked: false,
  };
  const normal = computeSkillDamage(dmgStats, mkSkill(), dmgBase);
  const withAd = computeSkillDamage(dmgStats, mkSkill(), dmgBase, [art]);
  assert.equal(withAd.adPerHit, 282);
  assert.equal(withAd.basePerHit, normal.perHit);
  assert.equal(withAd.perHit, normal.perHit + 282);
  assert.equal(withAd.adTotal, 282 * 2);
  assert.equal(withAd.total, normal.perHit * 2 + 282 * 2);
  // 暴擊模式也不會放大追傷
  const crit = computeSkillDamage(dmgStats, mkSkill(), { ...dmgBase, crit: "crit" }, [art]);
  assert.equal(crit.adPerHit, 282);
});

check("RTA：獨立符文 / 神器、最愛魔靈與速度隊長", () => {
  const raw = {
    unit_list: [{
      unit_id: 501, unit_master_id: 13413, class: 6, unit_level: 40,
      runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
    }],
    runes: [
      { rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] },
      { rune_id: 9102, occupied_id: 0, slot_no: 2, set_id: 3, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [8, 42], prefix_eff: [0, 0], sec_eff: [[8, 20, 0, 5]] },
    ],
    artifacts: [{
      rid: 7001, occupied_id: 0, type: 1, attribute: 3, unit_style: 0, natural_rank: 5, rank: 5, level: 15,
      pri_effect: [100, 1500, 15, 0, 0], sec_effects: [],
    }],
    favorite_unit_list: [{ type: 1, unit_id_list: [[501]] }],
    world_arena_rune_equip_list: [{ rune_id: 9102, occupied_id: 501 }],
    world_arena_artifact_equip_list: [{ artifact_id: 7001, occupied_id: 501, artifact_type: 1, slot: 1 }],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "rta.json");
  assert.equal(p.error, undefined, p.error);
  const a = p.account;
  assert.deepEqual(a.rta.favorites, [501]);
  assert.deepEqual(a.rta.loadouts[501].runes, [9102]);
  assert.deepEqual(a.rta.loadouts[501].artifacts, [7001]);
  assert.ok(p.warnings.some((w) => w.includes("RTA")));

  const m = MONSTERS.find((x) => x.id === 13413);
  const unit = a.units[0];
  const base = baseStats(m, 6, 40);
  const normal = rtaStats(base, [], [], 0, true);
  assert.equal(normal.spd, base.spd, "RTA 不套用一般速度圖騰");

  const view = rtaView(a, unit, m, 0, true);
  assert.equal(view.runes.length, 1);
  assert.equal(view.artifacts.length, 1);
  assert.equal(view.stats.spd, base.spd + 42 + 20 + 5, "RTA 符文主屬 + 副屬速度");
  assert.equal(view.stats.hp, base.hp + 1500, "RTA 神器主屬性計入面板");

  const leader = rtaStats(base, view.runes, view.artifacts, 24, true);
  assert.equal(leader.spd, base.spd + Math.ceil((base.spd * 24) / 100) + 42 + 20 + 5);
  assert.ok(leader.tick < view.stats.tick, "隊長加速後 RTA Tick 應下降");
});

check("配符 Include / Exclude / 鎖定符文", () => {
  const runes = [];
  for (let slot = 1; slot <= 6; slot++) {
    for (let k = 0; k < 2; k++) {
      runes.push({
        id: 10000 + slot * 10 + k, set: slot <= 3 ? 3 : 1, slot, grade: 6, level: 15,
        main: { t: 8, v: 40 + k }, prefix: { t: 0, v: 0 }, subs: [],
        occupied: 0, ancient: false, locked: false, eff: 50, effMax: 100,
      });
    }
  }
  const monster = MONSTERS.find((m) => m.id === 13413);
  const base = baseStats(monster, 6, 40);
  const common = {
    base, runes, required: [], min: {}, max: {}, bonus: defaultBonus(),
    pool: 2, allowEquipped: true, maxNodes: 200000,
  };
  const inc = optimize({ ...common, includeRunes: [10021] });
  assert.ok(inc.count > 0);
  const incBuilds = buildsOf(inc, runes, false, 8);
  assert.ok(incBuilds.every((b) => b.runes[1]?.id === 10021), "Include 符文必須固定在 2 號位");

  const exc = optimize({ ...common, excludeRunes: [10020] });
  const excBuilds = buildsOf(exc, runes, false, 8);
  assert.ok(excBuilds.every((b) => b.runes[1]?.id !== 10020), "Exclude 符文不可出現在結果");

  const lockedOther = optimize({ ...common, includeRunes: [10021], lockedRunes: [10021], targetUnit: 999 });
  assert.equal(lockedOther.count, 0, "鎖定在別的魔靈身上的符文不能用來配符");

  const lockedSame = optimize({ ...common, includeRunes: [10021], lockedRunes: [10021], targetUnit: 555 });
  runes.find((r) => r.id === 10021).occupied = 555;
  const lockedSame2 = optimize({ ...common, includeRunes: [10021], lockedRunes: [10021], targetUnit: 555 });
  assert.equal(lockedSame2.count, inc.count, "鎖定在目標魔靈身上的符文仍可使用");
  assert.ok(lockedSame.count >= 0);
});

check("神器追傷計算器：三圍、段數與神器效果", () => {
  const stats = { hp: 40000, atk: 3000, def: 2000, spd: 250 };
  const effects = { hp: 0.3, atk: 4, def: 4, spd: 40 };
  const r = calculateAd(stats, effects, 3);
  assert.deepEqual(r.parts, { hp: 120, atk: 120, def: 80, spd: 100 });
  assert.equal(r.perHit, 420);
  assert.equal(r.total, 1260);
  // 每個屬性分開無條件捨去
  const f = calculateAd({ hp: 33333, atk: 0, def: 0, spd: 0 }, { hp: 0.3, atk: 0, def: 0, spd: 0 }, 1);
  assert.equal(f.parts.hp, 99);

  const art = {
    id: 1, type: 1, attr: 3, style: 0, occupied: 0, main: { t: 100, v: 1500 },
    subs: [{ t: 218, v: 0.3 }, { t: 219, v: 4 }], level: 15, rank: 5, stars: 5, locked: false,
  };
  assert.deepEqual(artifactAdEffects(art), { hp: 0.3, atk: 4, def: 0, spd: 0 });
  const one = artifactAdResult(art, stats, 2);
  assert.equal(one.perHit, 240);
  assert.equal(one.total, 480);
  assert.deepEqual(addAdEffects({ hp: 1, atk: 2, def: 3, spd: 4 }, { hp: 1, atk: 1, def: 1, spd: 1 }), { hp: 2, atk: 3, def: 4, spd: 5 });
});

check("預設隊：解析 deck_list 與裝備快照", () => {
  const raw = {
    unit_list: [{
      unit_id: 501, unit_master_id: 13413, class: 6, unit_level: 40,
      runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
    }],
    runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
    deck_list: [{
      deck_type: 22, deck_seq: 3,
      unit_id_list: [501, 0, 0],
      leader_unit_id: 501,
      equip: [{ unit_id: 501, rune_id_list: [9001], artifact_id_list: [7001] }],
    }],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "decks.json");
  assert.equal(p.error, undefined, p.error);
  assert.equal(p.account.decks.length, 1);
  const d = p.account.decks[0];
  assert.equal(d.type, 22);
  assert.equal(d.seq, 3);
  assert.deepEqual(d.units, [501]);
  assert.equal(d.leader, 501);
  assert.deepEqual(d.equip[0].runes, [9001]);
  assert.deepEqual(d.equip[0].artifacts, [7001]);
  assert.ok(p.warnings.some((w) => w.includes("預設隊")));
});

check("常用符文：預設隊 / 防守隊與 RTA 使用次數累加排序", () => {
  const rune = (id) => ({
    rune_id: id, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15,
    pri_eff: [3, 160], prefix_eff: [0, 0], sec_eff: [],
  });
  const raw = {
    unit_list: [],
    runes: [101, 102, 103, 104].map(rune),
    deck_list: [
      { deck_type: 22, deck_seq: 1, unit_id_list: [501], leader_unit_id: 501,
        equip: [{ unit_id: 501, rune_id_list: [101, 102], artifact_id_list: [] }] },
      { deck_type: 22, deck_seq: 2, unit_id_list: [501], leader_unit_id: 501,
        equip: [{ unit_id: 501, rune_id_list: [101], artifact_id_list: [] }] },
    ],
    world_arena_rune_equip_list: [
      { rune_id: 101, occupied_id: 501 },
      { rune_id: 103, occupied_id: 501 },
    ],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "usage.json");
  assert.equal(p.error, undefined, p.error);
  const counts = buildRuneUseCounts(p.account);
  assert.deepEqual(counts.get(101), { deck: 2, rta: 1, total: 3 }, "同時在兩隊與 RTA 使用，次數累加");
  assert.deepEqual(counts.get(102), { deck: 1, rta: 0, total: 1 });
  assert.deepEqual(counts.get(103), { deck: 0, rta: 1, total: 1 });
  assert.equal(counts.get(104), undefined, "沒被用到的符文不會出現");
  const sorted = [...counts.entries()].sort((a, b) => b[1].total - a[1].total);
  assert.equal(sorted[0][0], 101, "最常用排最前面");
});

check("防守隊：解析競技場與據點戰防守", () => {
  const raw = {
    unit_list: [{
      unit_id: 501, unit_master_id: 13413, class: 6, unit_level: 40,
      runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
    }],
    runes: [{ rune_id: 9001, occupied_id: 501, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
    defense_deck_info: {
      wizard_id: 1,
      unit_id_list: [501],
      battle_power: 51448,
      equip: [{ unit_id: 501, rune_id_list: [9001], artifact_id_list: [7001] }],
    },
    server_arena_defense_deck_info: {
      wizard_id: 1,
      unit_id_list: [{ unit_id: 501, pos_id: 1 }],
      equip: [{ unit_id: 501, rune_id_list: [9001], artifact_id_list: [] }],
    },
    guildsiege_defense_deck_unit_list: [
      { guild_id: 9, deck_id: 111, wizard_id: 1, unit_id_list: [501] },
      { guild_id: 9, deck_id: 222, wizard_id: 1, unit_id_list: [502] },
    ],
    guildsiege_defense_deck_equip_list: {
      222: { wizard_id: 1, deck_id: 222, equip: [{ unit_id: 502, rune_id_list: [9002], artifact_id_list: [7002] }] },
    },
  };
  const p = parseAccountJSON(JSON.stringify(raw), "defense.json");
  assert.equal(p.error, undefined, p.error);
  assert.equal(p.account.defenseDecks.length, 4);
  const [arena, server, siege1, siege2] = p.account.defenseDecks;
  assert.equal(arena.type, 100);
  assert.deepEqual(arena.units, [501]);
  assert.equal(arena.battlePower, 51448);
  assert.deepEqual(arena.equip[0].runes, [9001]);
  assert.equal(server.type, 101);
  assert.deepEqual(server.units, [501]);
  assert.equal(siege1.type, 102);
  assert.equal(siege1.seq, 1);
  assert.deepEqual(siege1.units, [501]);
  assert.equal(siege2.seq, 2);
  assert.deepEqual(siege2.units, [502]);
  assert.deepEqual(siege2.equip[0].runes, [9002]);
  assert.deepEqual(siege2.equip[0].artifacts, [7002]);
  assert.ok(p.warnings.some((w) => w.includes("防守隊")));
});

check("防守隊：沒有防守資料時不產生隊伍", () => {
  const raw = {
    unit_list: [],
    runes: [{ rune_id: 9001, occupied_id: 0, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15, pri_eff: [2, 10], prefix_eff: [0, 0], sec_eff: [] }],
    guildsiege_defense_deck_unit_list: [],
  };
  const p = parseAccountJSON(JSON.stringify(raw), "nodef.json");
  assert.equal(p.error, undefined, p.error);
  assert.deepEqual(p.account.defenseDecks, []);
});

check("預設隊：速度隊長技的內容與屬性範圍", () => {
  assert.equal(deckContext(1), "arena");
  assert.equal(deckContext(2), "guild");
  assert.equal(deckContext(3), "dungeon");
  assert.equal(deckContext(100), "arena");
  assert.equal(deckContext(102), "guild");

  const ereshion = spdLeaderSkill(30713);
  assert.equal(ereshion.p, 33);
  assert.equal(ereshion.a, "Arena");
  assert.equal(spdLeaderApplies(ereshion, 3, "arena"), true);
  assert.equal(spdLeaderApplies(ereshion, 3, "guild"), false);

  const seara = spdLeaderSkill(15713);
  assert.equal(seara.p, 24);
  assert.equal(spdLeaderApplies(seara, 1, "guild"), true);
  assert.equal(spdLeaderApplies(seara, 1, "dungeon"), true);

  const inugami = spdLeaderSkill(11001);
  assert.equal(inugami.a, "Element");
  assert.equal(inugami.e, "Water");
  assert.equal(spdLeaderApplies(inugami, 1, "dungeon"), true);
  assert.equal(spdLeaderApplies(inugami, 2, "dungeon"), false);

  assert.equal(spdLeaderSkill(10514), null);
});

check("Speed Tick 計算器：速度、門檻與出手順序", () => {
  // 一般 7%
  assert.equal(tickFor(130, 7), 11);
  assert.equal(tickFor(477, 7), 3);
  assert.equal(minSpeedForTick(11, 7), 130);
  // RTA 1.5%
  assert.equal(tickFor(400, 1.5), 17);
  // 討伐 4.5%
  assert.equal(tickFor(300, 4.5), 8);

  const b = tickBrackets(7, 12);
  assert.equal(b[0].tick, 1);
  assert.equal(b[0].minSpeed, minSpeedForTick(1, 7));
  assert.equal(b[1].minSpeed, minSpeedForTick(2, 7));
  assert.equal(b[1].maxSpeed, b[0].minSpeed - 1);
  for (const x of b) {
    assert.equal(tickFor(x.minSpeed, 7), x.tick);
    if (Number.isFinite(x.maxSpeed) && x.maxSpeed >= x.minSpeed) assert.equal(tickFor(x.maxSpeed, 7), x.tick);
  }

  const unit = {
    id: "a", name: "A", monsterId: 0, baseSpd: 100, runeSpd: 100,
    swift: true, buff: false, artifactPct: 0, team: "blue", priority: 1,
  };
  const plain = calcUnitSpeeds(unit, { totem: 15, lead: 0 });
  // SWGT：ceil((1 + 0.15 + 0.25) × 100 + (100 − 25))
  assert.equal(plain.normal, 215);
  assert.equal(plain.buffed, 280); // ceil(215 × 1.3)
  assert.equal(plain.debuffed, 151); // ceil(215 × 0.7)
  const withArtifact = calcUnitSpeeds({ ...unit, artifactPct: 10 }, { totem: 15, lead: 0 });
  assert.equal(withArtifact.buffed, 286); // Buff 變成 +33%

  // 迅速加成 = ceil(基礎速度 × 25%)
  assert.equal(swiftSetBonus(101), 26);
  assert.equal(swiftSetBonus(120), 30);

  // 與 SWGT 相同的輸入必須得到相同的結果（數值取自 SWGT 頁面實測）
  const swgtNormal = (baseSpd, runeSpd, swift, lead) =>
    calcUnitSpeeds({ ...unit, baseSpd, runeSpd, swift }, { totem: 15, lead }).normal;
  assert.equal(swgtNormal(101, 191, true, 33), 340); // Ereshion
  assert.equal(swgtNormal(120, 0, true, 33), 178); // Kabilla
  assert.equal(swgtNormal(104, 0, false, 33), 154); // Wind Elder Horn
  assert.equal(swgtNormal(101, 0, false, 33), 150); // Jasmine

  const order = simulateTickOrder(
    [
      { id: "fast", name: "快", spd: 200, team: "blue", priority: 1 },
      { id: "slow", name: "慢", spd: 100, team: "red", priority: 2 },
    ],
    7,
    3,
  );
  // 一個 Tick 只有一隻出手，出手後攻條歸 0（溢出不保留）
  assert.equal(order[0].id, "fast");
  assert.equal(order[0].tick, 8);
  assert.equal(order[1].id, "slow");
  assert.equal(order[1].tick, 15);
  assert.equal(order[2].id, "fast");
  assert.equal(order[2].tick, 16);
  assert.equal(order[0].turn, 1);

  // 三隻同時達標時，一 Tick 只讓攻擊條最高（或 Priority 較前）的出手
  const triple = simulateTickOrder(
    [
      { id: "a", name: "A", spd: 200, team: "blue", priority: 1 },
      { id: "b", name: "B", spd: 190, team: "blue", priority: 2 },
      { id: "c", name: "C", spd: 180, team: "blue", priority: 3 },
    ],
    7,
    3,
  );
  assert.deepEqual(triple.map((e) => [e.tick, e.id]), [[8, "a"], [9, "b"], [10, "c"]]);

  // 拉條：兩隻同速，其中一隻在 Tick 5 拉 50% 攻擊條
  const adv = simulateAdvanced(
    [
      { id: "a", name: "A", spd: 100, team: "blue", priority: 1 },
      { id: "b", name: "B", spd: 100, team: "red", priority: 2 },
    ],
    7,
    { boosts: [{ id: "x", unitId: "a", tick: 5, pct: 50 }] },
    4,
    20,
  );
  assert.equal(adv.events[0].id, "a");
  assert.equal(adv.events[0].tick, 8);
  // Tick 表顯示「出手前」的攻擊條
  assert.equal(Math.round(adv.frames[7].cells.find((c) => c.unitId === "a").ab), 106);

  // 速度增減：只在指定的那一個 Tick 生效（與 SWGT 相同）
  const modded = simulateAdvanced(
    [{ id: "a", name: "A", spd: 100, team: "blue", priority: 1 }],
    7,
    { mods: [{ id: "m", unitId: "a", tick: 1, pct: 30 }] },
    4,
    3,
  );
  assert.equal(modded.frames[0].cells[0].ab.toFixed(3), "9.100"); // 130 × 7%
  assert.equal(modded.frames[1].cells[0].ab.toFixed(3), "16.100"); // 回到 100 速
  assert.equal(modded.frames[2].cells[0].ab.toFixed(3), "23.100");

  // 正向的速度增減會被神器「速度增加效果」放大：30% × 1.1 = 33%
  const modArt = simulateAdvanced(
    [{ id: "a", name: "A", spd: 100, team: "blue", priority: 1, artifactPct: 10 }],
    7,
    { mods: [{ id: "m", unitId: "a", tick: 1, pct: 30 }] },
    4,
    2,
  );
  assert.equal(modArt.frames[0].cells[0].ab.toFixed(3), "9.310"); // 133 × 7%

  // 負向的速度增減不吃神器
  const modDown = simulateAdvanced(
    [{ id: "a", name: "A", spd: 100, team: "blue", priority: 1, artifactPct: 10 }],
    7,
    { mods: [{ id: "m", unitId: "a", tick: 1, pct: -30 }] },
    4,
    2,
  );
  assert.equal(modDown.frames[0].cells[0].ab.toFixed(3), "4.900"); // 70 × 7%

  // 額外速度：% 加進圖騰／隊長桶（乘基礎速度），固定值加進符文速度
  const addBase = {
    id: "a", name: "A", spd: 115, baseSpd: 100, runeSpd: 0, bonusPct: 15,
    team: "blue", priority: 1,
  };
  const addPct = simulateAdvanced(
    [addBase],
    7,
    { adds: [{ id: "x", unitId: "a", tick: 1, value: 30, mode: "pct" }] },
    4,
    2,
  );
  // 115 → ceil((1 + 0.45) × 100) = 145
  assert.equal(addPct.frames[0].cells[0].ab.toFixed(3), "10.150");
  assert.equal(addPct.frames[1].cells[0].ab.toFixed(3), "18.200");
  const addFlat = simulateAdvanced(
    [addBase],
    7,
    { adds: [{ id: "x", unitId: "a", tick: 1, value: 30, mode: "flat" }] },
    4,
    2,
  );
  assert.equal(addFlat.frames[0].cells[0].ab.toFixed(3), "10.150"); // ceil(115 + 30)
  assert.equal(addFlat.frames[1].cells[0].ab.toFixed(3), "18.200");
});

/* ── 13. 一鍵配隊 ─────────────────────────────── */
console.log("\n[13] 一鍵配隊（整隊符文不重複）");

// 每個位置 8 顆；1–4 號迅速（3）、5–6 號意志（15），確保套裝需求一定配得出來。
const teamRunes = [];
for (let slot = 1; slot <= 6; slot++) {
  for (let k = 0; k < 8; k++) {
    const set = slot <= 4 ? 3 : 15;
    const mainT = slot === 2 ? 8 : slot === 6 ? 2 : slot === 4 ? 4 : slot === 1 || slot === 5 ? 3 : 5;
    const mainV = slot === 2 ? 30 + k : slot === 6 ? 55 : slot === 4 ? 50 : 140;
    const sec = [[8, 5 + k * 2, 0, 0]];
    if (slot === 2) sec.push([9, 4 + k, 0, 0]);
    teamRunes.push({
      rune_id: 700000 + slot * 100 + k,
      slot_no: slot, set_id: set, class: 6, rank: 5, upgrade_curr: 15,
      pri_eff: [mainT, mainV], prefix_eff: [0, 0], sec_eff: sec,
    });
  }
}
const teamAccount = parseAccountJSON(
  JSON.stringify({ unit_list: [], runes: teamRunes, building_list: [] }),
  "team.json",
);
assert.equal(teamAccount.error, undefined, teamAccount.error);
const teamRuneList = teamAccount.account.runes;
const teamBonus = {
  towerSpd: 0, towerAtk: 0, towerHp: 0, towerDef: 0,
  guildAtk: 0, guildHp: 0, guildDef: 0, guildCd: 0,
  leadSpd: 0, buffSpd: 0, useGuild: false, useElementTower: false, grind: true,
};

const mkTeamMember = (unitId, over = {}) => ({
  unitId,
  master: 1000 + unitId,
  label: `測試魔靈 ${unitId}`,
  base: { hp: 12000, atk: 700, def: 600, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 },
  role: "dps",
  weight: 10,
  sets: [{ set: 3, count: 4 }, { set: 15, count: 2 }],
  mains: {},
  min: {},
  focus: [],
  leadSpd: 0,
  ...over,
});

const teamReq = (size, over = {}) => ({
  members: Array.from({ length: size }, (_, i) => mkTeamMember(900 + i)),
  runes: teamRuneList,
  bonus: teamBonus,
  rta: false,
  pool: 7,
  topK: 20,
  beamWidth: 24,
  allowEquipped: true,
  relaxSub: false,
  intangible: false,
  excludeRunes: [],
  lockedRunes: [],
  maxNodesPerSearch: 400_000,
  diversify: true,
  alternatives: 3,
  ...over,
});

const planOf = (out) => {
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  return out.plan;
};

check("3 人：每人 6 顆，整隊符文不重複", () => {
  const plan = planOf(optimizeTeam(teamReq(3)));
  assert.equal(plan.members.length, 3);
  const ids = plan.members.flatMap((m) => m.runeIds);
  assert.equal(ids.length, 18);
  assert.equal(new Set(ids).size, 18, "整隊符文不可重複");
  for (const m of plan.members) {
    assert.equal(new Set(m.runeIds).size, 6, "每人 6 顆");
    assert.equal(m.sets[3], 4, "迅速 ×4");
    assert.equal(m.sets[15], 2, "意志 ×2");
  }
  assert.ok(plan.teamScore > 0, "隊伍分數應大於 0");
});

check("3 隻都要暴走×4＋意志×2：符文剛好夠時不可被搶光而錯誤破套", () => {
  // 每格只有 3 顆（1–4 號暴走、5–6 號意志），三隻都要高速度下限：
  // 最佳配裝會互相搶最快的符文，必須重新平衡分配，而不是解放套裝。
  const vw = [];
  for (let slot = 1; slot <= 6; slot++) {
    const set = slot <= 4 ? 13 : 15;
    for (let k = 0; k < 3; k++) {
      vw.push({
        rune_id: 750000 + slot * 100 + k,
        slot_no: slot,
        set_id: set,
        class: 6,
        rank: 5,
        upgrade_curr: 15,
        pri_eff: [slot === 2 || slot === 6 ? 2 : slot === 4 ? 9 : 3, slot === 4 ? 58 : 140],
        prefix_eff: [0, 0],
        sec_eff: [[8, 30 + k * 2], [9, 10], [2, 12], [4, 12]],
      });
    }
  }
  const parsed = parseAccountJSON(JSON.stringify({ unit_list: [], runes: vw, building_list: [] }), "vw.json");
  assert.equal(parsed.error, undefined, parsed.error);
  const minSpd = speedForTick(5, false);
  const mk = (id) => mkTeamMember(id, {
    sets: [{ set: 13, count: 4 }, { set: 15, count: 2 }],
    mains: { 2: 2, 4: 9, 6: 2 },
    min: { cr: 100, spd: minSpd },
    focus: [{ key: "hp", weight: 6 }, { key: "atk", weight: 6 }, { key: "def", weight: 6 }, { key: "spd", weight: 6 }],
  });
  const plan = planOf(
    optimizeTeam(
      teamReq(3, {
        runes: parsed.account.runes,
        members: [mk(900), mk(901), mk(902)],
        pool: 10,
        topK: 60,
        beamWidth: 48,
        maxNodesPerSearch: 4_000_000,
      }),
    ),
  );
  assert.equal(new Set(plan.members.flatMap((m) => m.runeIds)).size, 18, "整隊符文不可重複");
  for (const m of plan.members) {
    assert.equal(m.sets[13], 4, "每隻都應保留暴走 ×4");
    assert.equal(m.sets[15], 2, "每隻都應保留意志 ×2");
  }
  assert.ok(plan.notes.every((n) => !n.includes("破套")), "不應誤報破套");
});

check("暴走意志＋高速＋百命：命中符文不可被熱門符文擠出候選池", () => {
  // 每格同時有暴走與意志；命中符文速度較低、焦點分數也較低。
  // 舊版先把「指定套裝 top4×2＋速度 top5」塞滿每格 10 顆名額，命中符文被切掉就誤判配不到。
  const accRunes = [];
  for (let slot = 1; slot <= 6; slot++) {
    for (const set of [13, 15]) {
      for (let k = 0; k < 9; k++) {
        const accRune = k >= 5;
        const spd = accRune ? 20 + (k - 5) : 40 + (k % 4) * 2;
        const sec = [[8, spd], [9, 10]];
        if (accRune) sec.push([12, 35], [2, 8]);
        else sec.push([2, 20], [4, 12]);
        accRunes.push({
          rune_id: 780000 + set * 1000 + slot * 100 + k,
          slot_no: slot,
          set_id: set,
          class: 6,
          rank: 5,
          upgrade_curr: 15,
          pri_eff: [slot === 2 || slot === 6 ? 2 : slot === 4 ? 9 : 3, slot === 4 ? 58 : 140],
          prefix_eff: [0, 0],
          sec_eff: sec,
        });
      }
    }
  }
  const parsed = parseAccountJSON(JSON.stringify({ unit_list: [], runes: accRunes, building_list: [] }), "acc.json");
  assert.equal(parsed.error, undefined, parsed.error);
  const plan = planOf(
    optimizeTeam(
      teamReq(1, {
        runes: parsed.account.runes,
        pool: 10,
        topK: 60,
        beamWidth: 24,
        maxNodesPerSearch: 4_000_000,
        members: [
          mkTeamMember(900, {
            sets: [{ set: 13, count: 4 }, { set: 15, count: 2 }],
            mains: { 2: 2, 4: 9, 6: 2 },
            min: { cr: 100, spd: speedForTick(5, false), acc: 100 },
            focus: [{ key: "hp", weight: 6 }, { key: "atk", weight: 6 }, { key: "def", weight: 6 }, { key: "spd", weight: 6 }],
          }),
        ],
      }),
    ),
  );
  const m = plan.members[0];
  assert.equal(m.sets[13], 4, "應保留暴走 ×4");
  assert.equal(m.sets[15], 2, "應保留意志 ×2");
  assert.ok(m.stats.acc >= 100, `命中只有 ${m.stats.acc}`);
  assert.equal(plan.notes.length, 0, "不應放寬任何條件");
});

check("4 人 / 5 人：整隊符文仍不重複", () => {
  for (const size of [4, 5]) {
    const plan = planOf(optimizeTeam(teamReq(size)));
    const ids = plan.members.flatMap((m) => m.runeIds);
    assert.equal(plan.members.length, size);
    assert.equal(ids.length, size * 6);
    assert.equal(new Set(ids).size, size * 6, `${size} 人隊伍符文不可重複`);
  }
});

check("同一輸入可重現相同結果", () => {
  const a = planOf(optimizeTeam(teamReq(3)));
  const b = planOf(optimizeTeam(teamReq(3)));
  assert.deepEqual(
    a.members.map((m) => m.runeIds),
    b.members.map((m) => m.runeIds),
  );
});

check("可回傳多組替代隊伍，且每組符文都不重複", () => {
  const plan = planOf(optimizeTeam(teamReq(3, { alternatives: 20, beamWidth: 24 })));
  const plans = [plan, ...plan.alternatives];
  assert.equal(plans.length, 20, "應回傳 20 組隊伍");
  const keys = plans.map((p) => p.members.map((m) => m.runeIds.join(",")).join("|"));
  assert.equal(new Set(keys).size, 20, "20 組隊伍的符文分配不可重複");
  for (const p of plans) {
    assert.equal(p.members.length, 3);
    assert.equal(new Set(p.members.flatMap((m) => m.runeIds)).size, 18, "每組隊伍符文不可重複");
  }
});

check("逐隻配＋排除：每隻選好後排除符文，整隊不重複", () => {
  const chosen = [];
  const excluded = new Set();
  for (let i = 0; i < 3; i++) {
    const spec = mkTeamMember(900 + i);
    const res = optimize({
      base: spec.base,
      runes: teamRuneList,
      required: spec.sets,
      min: {},
      max: {},
      bonus: { ...teamBonus, leadSpd: 0, useGuild: false, grind: true },
      pool: 7,
      allowEquipped: true,
      targetUnit: spec.unitId,
      rta: false,
      maxNodes: 400_000,
      mainFilters: {},
      relaxSub: false,
      intangible: false,
      focus: [],
      excludeRunes: [...excluded],
      includeRunes: [],
      lockedRunes: [],
      topK: 20,
      objective: "dps",
    });
    assert.ok((res.topBuilds?.length ?? 0) > 0, `第 ${i + 1} 隻應有候選配裝`);
    const best = res.topBuilds[0];
    chosen.push(best);
    for (const id of best.runeIds) excluded.add(id);
  }
  assert.equal(new Set(chosen.flatMap((b) => b.runeIds)).size, 18, "逐隻選完 3 隻共 18 顆且不重複");
  for (const b of chosen) assert.equal(new Set(b.runeIds).size, 6, "每隻 6 顆符文");
});

check("攻擊順序：配出來的速度依 order 嚴格遞減", () => {
  const plan = planOf(
    optimizeTeam(
      teamReq(3, {
        members: [
          mkTeamMember(900, { order: 3 }),
          mkTeamMember(901, { order: 1 }),
          mkTeamMember(902, { order: 2 }),
        ],
      }),
    ),
  );
  const byOrder = [...plan.members].sort((a, b) => a.order - b.order);
  assert.deepEqual(byOrder.map((m) => m.order), [1, 2, 3]);
  for (let i = 1; i < byOrder.length; i++) {
    assert.ok(
      byOrder[i - 1].stats.spd > byOrder[i].stats.spd,
      `順序 ${byOrder[i - 1].order} 的速度 ${byOrder[i - 1].stats.spd} 應大於順序 ${byOrder[i].order} 的 ${byOrder[i].stats.spd}`,
    );
  }
});

check("攻擊順序：5 人也能依 order 嚴格遞減", () => {
  const plan = planOf(
    optimizeTeam(
      teamReq(5, {
        members: [
          mkTeamMember(900, { order: 5 }),
          mkTeamMember(901, { order: 4 }),
          mkTeamMember(902, { order: 3 }),
          mkTeamMember(903, { order: 2 }),
          mkTeamMember(904, { order: 1 }),
        ],
      }),
    ),
  );
  const byOrder = [...plan.members].sort((a, b) => a.order - b.order);
  for (let i = 1; i < byOrder.length; i++) {
    assert.ok(
      byOrder[i - 1].stats.spd > byOrder[i].stats.spd,
      `順序 ${byOrder[i - 1].order} 的速度 ${byOrder[i - 1].stats.spd} 應大於順序 ${byOrder[i].order} 的 ${byOrder[i].stats.spd}`,
    );
  }
  assert.equal(new Set(plan.members.flatMap((m) => m.runeIds)).size, 30, "5 人符文不可重複");
});

check("一鍵配隊：數值上限（速度 / 體力 / 攻擊）", () => {
  const plan = planOf(
    optimizeTeam(
      teamReq(3, {
        members: [
          mkTeamMember(900, { max: { spd: 260 } }),
          mkTeamMember(901, { max: { hp: 30000 } }),
          mkTeamMember(902, { max: { atk: 1600 } }),
        ],
      }),
    ),
  );
  const byUnit = new Map(plan.members.map((m) => [m.unitId, m]));
  assert.ok(byUnit.get(900).stats.spd <= 260, `速度 ${byUnit.get(900).stats.spd} 超過上限 260`);
  assert.ok(byUnit.get(901).stats.hp <= 30000, `體力 ${byUnit.get(901).stats.hp} 超過上限 30000`);
  assert.ok(byUnit.get(902).stats.atk <= 1600, `攻擊 ${byUnit.get(902).stats.atk} 超過上限 1600`);
  assert.equal(new Set(plan.members.flatMap((m) => m.runeIds)).size, 18, "符文不可重複");
});

check("3×2：三個 2 件套可合成同一套裝 6 件", () => {
  const willRunes = [];
  for (let slot = 1; slot <= 6; slot++) {
    const rune = teamRunes.find((r) => r.slot_no === slot);
    willRunes.push({ ...rune, rune_id: 800000 + slot, set_id: 15 });
  }
  const p = parseAccountJSON(JSON.stringify({ unit_list: [], runes: willRunes, building_list: [] }), "will6.json");
  assert.equal(p.error, undefined, p.error);
  const plan = planOf(
    optimizeTeam(
      teamReq(1, {
        runes: p.account.runes,
        members: [
          mkTeamMember(900, {
            sets: [{ set: 15, count: 2 }, { set: 15, count: 2 }, { set: 15, count: 2 }],
          }),
        ],
      }),
    ),
  );
  assert.equal(plan.members[0].sets[15], 6, "應使用 6 件意志（3×2）");
  assert.equal(plan.members[0].runeIds.length, 6, "應裝備 6 顆符文");
});

check("固定符文（includeRunes）一定會入選", () => {
  const pinned = teamRuneList.find((r) => r.slot === 2);
  const plan = planOf(
    optimizeTeam(
      teamReq(3, {
        members: [
          mkTeamMember(900, { includeRunes: [pinned.id] }),
          mkTeamMember(901),
          mkTeamMember(902),
        ],
      }),
    ),
  );
  const ids = plan.members.flatMap((m) => m.runeIds);
  assert.ok(ids.includes(pinned.id), "固定符文沒有被使用");
  assert.equal(new Set(ids).size, ids.length, "固定後仍不可重複");
});

check("數值下限不可能時回傳錯誤，而不是丟例外", () => {
  const out = optimizeTeam(
    teamReq(3, {
      members: [mkTeamMember(900, { min: { spd: 9999 } }), mkTeamMember(901), mkTeamMember(902)],
    }),
  );
  assert.equal(out.ok, false);
  assert.match(out.error, /無法為/);
  assert.equal(out.unitId, 900);
});

check("符文數量不足時回傳錯誤", () => {
  const out = optimizeTeam(teamReq(3, { runes: teamRuneList.filter((r) => r.slot !== 3) }));
  assert.equal(out.ok, false);
  assert.match(out.error, /無法為|衝突/);
});

check("主屬性不可能時會自動放寬並在結果標示", () => {
  const out = optimizeTeam(
    teamReq(3, {
      members: [
        mkTeamMember(900, { mains: { 2: 11 } }),
        mkTeamMember(901),
        mkTeamMember(902),
      ],
    }),
  );
  const plan = planOf(out);
  assert.equal(plan.members.length, 3);
  assert.ok(plan.notes.some((n) => n.includes("不限主屬性")), "應標示放寬主屬性");
});

check("topK 模式只回傳前 K 組，且依目標分數排序", () => {
  const res = optimize({
    base: { hp: 12000, atk: 700, def: 600, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 },
    runes: teamRuneList,
    required: [],
    min: {},
    max: {},
    bonus: teamBonus,
    pool: 7,
    allowEquipped: true,
    targetUnit: 0,
    rta: false,
    maxNodes: 400_000,
    topK: 5,
    objective: "spd",
  });
  assert.ok(res.topBuilds, "topK 模式應回傳 topBuilds");
  assert.equal(res.topBuilds.length, 5);
  for (let i = 1; i < res.topBuilds.length; i++) {
    assert.ok(
      res.topBuilds[i - 1].objective >= res.topBuilds[i].objective,
      "topBuilds 應依目標分數由高到低",
    );
  }
  assert.ok(res.topBuilds.every((b) => b.runeIds.length === 6), "每組應有 6 顆符文");
  assert.equal(objectiveOf(res.topBuilds[0].stats, "spd"), res.topBuilds[0].stats.spd);
});

check("topK：先滿足速度下限，再依目標（綜合）排序", () => {
  // 面板額外 40 速；沒有圖騰 / 隊長 / 強化時，戰鬥速度下限就是 100 + 40。
  const minSpd = battleSpeedForPanelExtra(100, 40, 0);
  const res = optimize({
    base: { hp: 12000, atk: 700, def: 600, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 },
    runes: teamRuneList,
    required: [],
    min: { spd: minSpd },
    max: {},
    bonus: teamBonus,
    pool: 7,
    allowEquipped: true,
    targetUnit: 0,
    rta: false,
    maxNodes: 400_000,
    topK: 5,
    objective: "support",
  });
  assert.equal(res.topBuilds.length, 5);
  for (const b of res.topBuilds) {
    assert.ok(b.stats.spd >= minSpd, `速度 ${b.stats.spd} 低於下限 ${minSpd}`);
    assert.ok(b.stats.panelSpd - 100 >= 40, `面板額外速度只有 ${b.stats.panelSpd - 100}`);
  }
  for (let i = 1; i < res.topBuilds.length; i++) {
    assert.ok(
      objectiveOf(res.topBuilds[i - 1].stats, "support") >=
        objectiveOf(res.topBuilds[i].stats, "support"),
      "符合下限後應依綜合目標由高到低排序",
    );
  }
});

check("隊長技只影響速度目標（leadSpd 逐隻帶入）", () => {
  const noLead = planOf(optimizeTeam(teamReq(1, { members: [mkTeamMember(900, { role: "speed" })] })));
  const withLead = planOf(
    optimizeTeam(
      teamReq(1, { members: [mkTeamMember(900, { role: "speed", leadSpd: 30 })] }),
    ),
  );
  assert.ok(
    withLead.members[0].stats.spd > noLead.members[0].stats.spd,
    "速度隊長技應提高面板速度",
  );
  assert.equal(roleObjective("speed"), "spd");
  assert.equal(roleObjective("dps"), "dps");
  assert.equal(roleObjective("tank"), "tank");
  assert.equal(roleObjective("support"), "support");
  assert.equal(roleObjective("free"), "score", "自由定位不假設角色目標，改用符文評分");
  assert.equal(TEAM_ROLE_LABELS.free, "自由");
});

check("優先順序：第 1 優先的魔靈拿到個人最佳（字典序）", () => {
  const plan = planOf(
    optimizeTeam(
      teamReq(3, {
        members: [
          mkTeamMember(900, { priority: 1 }),
          mkTeamMember(901, { priority: 2 }),
          mkTeamMember(902, { priority: 3 }),
        ],
      }),
    ),
  );
  assert.equal(plan.members[0].priority, 1);
  assert.ok(plan.members[0].norm > 0.999, `優先 1 應拿到個人最佳，實際 ${plan.members[0].norm}`);
  const ids = plan.members.flatMap((m) => m.runeIds);
  assert.equal(new Set(ids).size, ids.length, "優先順序模式下符文仍不可重複");
});

check("技能傷害目標：分數等於技能傷害，優先 1 會最大化它", () => {
  // Kaito S3 的公式：ATK × (SPD + 192) / 41（同時吃攻擊與速度）
  const skill = {
    id: 999001, n: "測試技能", slot: 3, hits: 1, aoe: false, passive: false,
    cool: 4, max: 5, f: "{ATK}*({SPD} + 192)/41", raw: "", sc: [], up: 0, e: [], d: "",
  };
  const opts = {
    crit: "average", skillUps: true, enemyDef: 0, enemyMaxHp: 0, enemyHpPct: 100,
    enemySpd: 0, selfHpPct: 100, atkBuff: 0, leadAtk: 0, defBreak: false, brand: false,
    ignoreDef: false, aliveEnemies: 1, alliesAlive: 4, useGuild: false, enemyEl: 0,
    useArtifacts: false,
  };
  const plan = planOf(
    optimizeTeam(
      teamReq(3, {
        members: [
          mkTeamMember(900, { priority: 1, objective: "skill", skillObjective: { skill, opts } }),
          mkTeamMember(901),
          mkTeamMember(902),
        ],
      }),
    ),
  );
  const m = plan.members[0];
  assert.equal(m.objective, "skill");
  const dmg = computeSkillDamage(m.stats, skill, opts).total;
  assert.ok(dmg > 0, "技能傷害應大於 0");
  assert.ok(Math.abs(m.score - dmg) < 1e-6, `分數 ${m.score} 應等於技能傷害 ${dmg}`);
  assert.ok(m.norm > 0.999, `優先 1 應拿到技能傷害最佳，實際 ${m.norm}`);
});

check("隊型預設涵蓋 3 / 4 / 5 人與角色", () => {
  assert.ok(TEAM_TEMPLATES.length >= 4);
  assert.ok(TEAM_TEMPLATES.every((t) => [3, 4, 5].includes(t.size)));
  assert.ok(TEAM_TEMPLATES.some((t) => t.size === 4));
  assert.ok(TEAM_TEMPLATES.some((t) => t.size === 5));

  const speed = teamTemplateOf("guild-speed");
  const m3 = templateMembers(speed, 3);
  assert.deepEqual(m3.map((m) => m.role), ["speed", "booster", "dps"]);
  // 速隊長＋提條＋主力打手：提條先手 → 主力打手 → 速隊長
  assert.deepEqual(m3.map((m) => m.order ?? 1), [3, 1, 2]);
  assert.ok(templateMembers(teamTemplateOf("arena-4"), 4).every((m) => (m.order ?? 1) === 1));

  const m5 = templateMembers(speed, 5);
  assert.equal(m5.length, 5);
  assert.deepEqual(m5.slice(3).map((m) => m.title), ["自訂 4", "自訂 5"]);
  // 回傳的是複本，修改不應污染原始隊型
  m5[0].sets[0].count = 2;
  assert.equal(templateMembers(speed, 3)[0].sets[0].count, 4);
  assert.equal(teamTemplateOf("no-such-id").id, "custom");

  const used = new Set(TEAM_TEMPLATES.flatMap((t) => t.members.map((m) => m.role)));
  for (const role of ["speed", "booster", "dps", "tank", "support"]) {
    assert.ok(used.has(role), `隊型應包含 ${role} 角色`);
  }
  assert.ok(TEAM_ROLE_LABELS.tank.includes("坦克"));
});

check("一鍵配隊：依技能自動判定角色與出手順序", () => {
  // 風忍（唯一速度隊長技）／風武（剩餘）／風格（基礎速度最高且有提條技能）
  const units = [
    { master: 13513, element: 3, baseSpd: 107 },
    { master: 16913, element: 3, baseSpd: 103 },
    { master: 11513, element: 3, baseSpd: 111 },
  ];
  assert.equal(hasAtbBoost(SKILLS, 11513), true, "風格 S3 應判定為提條技能");
  assert.equal(hasAtbBoost(SKILLS, 13513), false, "風忍只有吸收對手攻擊條，不算提條");
  assert.equal(hasAtbBoost(SKILLS, 16913), false);

  const out = autoAssignRoles({ units, slots: ["speed", "booster", "dps"], context: "guild", skillData: SKILLS });
  assert.ok(out);
  assert.equal(out.leadPct, 30, "風忍速度隊長技 30% 應自動帶入");
  assert.equal(out.leaderIndex, 0);
  assert.equal(out.boosterIndex, 2);
  assert.deepEqual(out.assignments.map((a) => a.role), ["speed", "dps", "booster"]);
  // 出手順序：提條 1 → 打手 2 → 速隊長 3
  const byOrder = [...out.assignments].sort((a, b) => a.order - b.order);
  assert.deepEqual(byOrder.map((a) => a.role), ["booster", "dps", "speed"]);
  assert.ok(out.assignments.every((a) => a.leadPct == null), "全員同屬性時都吃得到隊長技");

  // 三坦／自訂隊型維持原設定，不自動改角色
  assert.equal(autoAssignRoles({ units, slots: ["tank", "tank", "tank"], context: "guild", skillData: SKILLS }), null);

  // 「自由」不屬於任何定位，自動安排時不會被塞角色
  const freeOut = autoAssignRoles({ units, slots: ["speed", "booster", "free"], context: "guild", skillData: SKILLS });
  assert.ok(freeOut);
  assert.ok(freeOut.assignments.every((a) => a.role !== "free"), "自由不會被自動指派");
});

check("水舞型提條打手：自動分配速隊長／提條／打手與提條 15%＋速度強化", () => {
  const t = teamTemplateOf("sky-dancer-booster-dps");
  assert.equal(t.autoRule, "dancer");
  assert.equal(t.content, "guild");
  const slots = templateMembers(t, 3);
  assert.deepEqual(slots.map((m) => m.role), ["speed", "booster", "dps"]);
  assert.deepEqual([slots[0].sets[0].set, slots[0].sets[1].set, slots[0].mains[2], slots[0].mains[4], slots[0].mains[6]], [3, 15, 8, 10, 4], "速隊長＝迅速意志、速爆傷攻");
  assert.deepEqual(slots[0].focus.map((f) => f.key), ["hp", "atk", "cd", "spd"]);
  assert.deepEqual([slots[1].sets.length, slots[1].mains[2], slots[1].mains[4], slots[1].mains[6]], [1, 8, 2, 2], "提條＝迅速＋雜符、速體體");
  assert.deepEqual([slots[2].sets[0].set, slots[2].sets[1].set, slots[2].mains[2], slots[2].mains[4], slots[2].mains[6], slots[2].min.cr], [3, 4, 8, 10, 4, 100], "打手＝迅刀、速爆傷攻、百爆");
  assert.deepEqual(slots[2].focus.map((f) => f.key), ["atk", "cr", "cd", "spd"]);

  // 水舞（水天空舞女，據點戰 28% 速隊長）／光狼人（全隊速度強化）／風武士（打手）
  const units = [
    { master: 18301, element: 1, baseSpd: 100 },
    { master: 14004, element: 4, baseSpd: 99 },
    { master: 16903, element: 3, baseSpd: 102 },
  ];
  const out = autoAssignDancerRoles({ units, context: "guild", skillData: SKILLS });
  assert.ok(out);
  assert.equal(out.leadPct, 28, "應自動帶入 28% 速度隊長技");
  assert.equal(out.leaderIndex, 0);
  assert.equal(out.boosterIndex, 1, "光狼人有全隊速度強化技能，應成為提條角");
  assert.deepEqual(out.assignments.map((a) => a.role), ["speed", "booster", "dps"]);
  assert.equal(out.assignments[1].order, 1, "提條角攻擊順序 1");
  assert.equal(out.boostPct, 15, "另外兩隻應帶入 15% 提條");
  assert.equal(out.speedBuff, true, "另外兩隻應帶入速度強化");
});

check("速隊長(保護)・水瓜・打手：自動分配角色、配置與 4 號主屬性二選一", () => {
  const t = teamTemplateOf("chilling-shield-dps");
  assert.equal(t.autoRule, "chilling");
  const slots = templateMembers(t, 3);
  assert.deepEqual(slots.map((m) => m.role), ["speed", "booster", "dps"]);
  assert.deepEqual([slots[0].sets[0].set, slots[0].sets[1].set, slots[0].mains[4]], [3, 16, 2], "速隊長＝迅速保護、體%");
  assert.deepEqual([slots[1].sets[0].set, slots[1].sets[1].set, slots[1].mains[6]], [3, 15, 2], "水瓜＝迅速意志、6 號體%");
  assert.deepEqual(slots[1].mainAlternatives?.[4], [9, 2], "水瓜 4 號主屬性＝暴擊率或體力%");
  assert.deepEqual([slots[2].sets[0].set, slots[2].sets[1].set, slots[2].min.cr], [3, 4, 70], "打手＝迅刀、暴率下限 70%");
  assert.deepEqual(slots[2].focus.map((f) => f.key), ["spd", "cr", "cd", "atk"]);

  // 水舞（速度隊長）／Chilling（水瓜）／風武士（打手）
  const units = [
    { master: 18301, element: 1, baseSpd: 100 },
    { master: 20711, element: 1, baseSpd: 101 },
    { master: 16903, element: 3, baseSpd: 102 },
  ];
  const out = autoAssignChillingRoles({ units, context: "guild", skillData: SKILLS });
  assert.ok(out);
  assert.equal(out.leaderIndex, 0);
  assert.equal(out.boosterIndex, 1, "Chilling 應成為水瓜");
  assert.deepEqual(out.assignments.map((a) => a.role), ["speed", "booster", "dps"]);
  assert.deepEqual(out.assignments.map((a) => a.order), [3, 1, 2]);
  assert.equal(out.boostPct, 0, "水瓜沒有提條 %");
  assert.equal(out.speedBuff, true, "速隊長與打手有速度強化");
});

check("速度不足：保留指定套裝／主屬性，改用最高速度並回報最高速度", () => {
  const out = optimizeTeam(
    teamReq(1, {
      members: [
        mkTeamMember(900, {
          sets: [{ set: 3, count: 4 }, { set: 15, count: 2 }],
          min: { spd: 9999 },
          strictSetup: true,
          speedShortfallFallback: true,
        }),
      ],
    }),
  );
  const plan = planOf(out);
  assert.equal(plan.members[0].sets[3], 4, "應保留迅速 ×4");
  assert.equal(plan.members[0].sets[15], 2, "應保留意志 ×2");
  assert.equal(plan.speedShortfall?.length, 1, "應回報 1 個速度不足成員");
  assert.ok(plan.speedShortfall[0].maxPanelSpd > 0, "應有最高面板速度");
  assert.equal(plan.speedShortfall[0].requiredBattleSpd, 9999);
});

check("一鍵配隊：角色預設配裝", () => {
  const booster = roleSetup("booster");
  assert.deepEqual(
    [booster.set4, booster.set2, booster.mains[2], booster.mains[4], booster.mains[6]],
    [3, 15, 8, 2, 2],
    "提條＝迅速＋意志、速體體",
  );
  for (const role of ["speed", "dps"]) {
    const s = roleSetup(role);
    assert.deepEqual(
      [s.set4, s.set2, s.mains[2], s.mains[4], s.mains[6], s.min.cr],
      [3, 4, 8, 10, 4, 100],
      `${role}＝迅速＋刀刃、速傷攻、暴率 100%`,
    );
  }
  const free = roleSetup("free");
  assert.deepEqual([free.set4, free.set2, free.min, free.focus.length], [0, 0, {}, 0], "自由＝不套用任何預設配裝");
});

check("面板速度下限換算：圖騰 / 隊長 / 強化會另外計入戰鬥速度", () => {
  // 一鍵配隊的「面板速度（額外）」下限：使用者輸入 200 就是要符文多 200 速，
  // 不能讓速度圖騰 / 隊長 / Buff 把不足的符文速度補掉。
  assert.equal(battleSpeedForPanelExtra(100, 200, 0), 300);
  assert.equal(battleSpeedForPanelExtra(100, 200, 15), 315);
  assert.equal(battleSpeedForPanelExtra(60, 200, 15), 269); // 60 × 15% = 9 → 269
  assert.equal(battleSpeedForPanelExtra(111, 230, 45), 391); // 隊長 30 + 圖騰 15
  assert.equal(battleSpeedForPanelExtra(100, 0, 15), 115);
});

check("接速：面板速度與速度強化倍率", () => {
  assert.equal(panelSpeed(111, 100), 211);
  assert.equal(panelSpeed(111, 0), null);
  assert.equal(panelExtraFor(111, 211), 100);
  assert.equal(panelExtraFor(111, 100), 0);
  assert.equal(speedBuffPct(false, 20), 0);
  assert.equal(speedBuffPct(true, 0), 30);
  assert.equal(speedBuffPct(true, 20), 36);
  assert.equal(tickWithBoost(286, 7), 5);
  assert.equal(tickWithBoost(167, 7, 30), 6);
  assert.equal(opponentAttackBar({ tick: 6, ratePct: 7, opponentSpeed: 391 }), 164.22);
  // 提條角出手後才吃到提條：391 風格（T4）之後，291 的風武士是 T5 而不是 T4
  assert.equal(tickAfterBoost({ speed: 291, ratePct: 7, boostPct: 30, buffPct: 30, buffStartTick: 4 }), 5);
  // 288 雖然 T5 就滿 100%，但攻擊條仍低於同速鏡像風格（136.85%）→ 會被插隊
  assert.equal(tickAfterBoost({ speed: 288, ratePct: 7, boostPct: 30, buffPct: 30, buffStartTick: 4 }), 5);
  assert.ok(288 * 0.07 * 5.3 + 30 < opponentAttackBar({ tick: 5, ratePct: 7, opponentSpeed: 391 }));
});

check("接速：鏡像對手的攻擊條就是門檻", () => {
  // 風格 391 → T4；提條 30%、速度強化 30%
  assert.equal(followSpeedAgainstOpponent({ targetTick: 5, ratePct: 7, opponentSpeed: 391, boostPct: 30, buffPct: 30, buffStartTick: 4 }), 289);
  assert.equal(followSpeedAgainstOpponent({ targetTick: 6, ratePct: 7, opponentSpeed: 391, boostPct: 30, buffPct: 30, buffStartTick: 4 }), 291);
  // 風格 341 → T5 的情況
  assert.equal(followSpeedAgainstOpponent({ targetTick: 6, ratePct: 7, opponentSpeed: 341, boostPct: 30, buffPct: 30, buffStartTick: 5 }), 257);
  assert.equal(followSpeedAgainstOpponent({ targetTick: 7, ratePct: 7, opponentSpeed: 341, boostPct: 30, buffPct: 30, buffStartTick: 5 }), 258);
  // 沒有提條 / 速度強化：同速度只能打平，門檻就是對手速度
  assert.equal(followSpeedAgainstOpponent({ targetTick: 6, ratePct: 7, opponentSpeed: 341 }), 341);
  // 神器放大 Buff → 門檻下降
  assert.equal(followSpeedAgainstOpponent({ targetTick: 5, ratePct: 7, opponentSpeed: 391, boostPct: 30, buffPct: 36, buffStartTick: 4 }), 285);
});

check("接速：套用下限時保持攻擊順序（後面的下限較高會把前面一起調快）", () => {
  // 樓主情境：Nicki 第 3、Celestara 第 4；後面要接的 Tick 較晚，下限反而較高。
  const speeds = orderSafeFloorSpeeds([
    { index: 0, order: 1, floor: null, current: 222 },
    { index: 1, order: 2, floor: 257, current: null },
    { index: 2, order: 3, floor: 257, current: null },
    { index: 3, order: 4, floor: 268, current: null },
  ]);
  assert.equal(speeds.get(3), 268);
  assert.equal(speeds.get(2), 269);
  assert.equal(speeds.get(1), 270);
  assert.equal(speeds.get(0), 271);

  // 下限本來就遞減時不動，維持原本速度
  const kept = orderSafeFloorSpeeds([
    { index: 0, order: 1, floor: null, current: 300 },
    { index: 1, order: 2, floor: 280, current: null },
    { index: 2, order: 3, floor: 260, current: null },
    { index: 3, order: 4, floor: 240, current: null },
  ]);
  assert.deepEqual([0, 1, 2, 3].map((i) => kept.get(i)), [300, 280, 260, 240]);

  // 相同順序（並排）不強制比速度
  const tied = orderSafeFloorSpeeds([
    { index: 0, order: 1, floor: null, current: 250 },
    { index: 1, order: 2, floor: 200, current: null },
    { index: 2, order: 2, floor: 240, current: null },
  ]);
  assert.equal(tied.get(1), 200);
  assert.equal(tied.get(2), 240);
});

check("接速：保留目前速度的順序安全下限（只調高、不調低）", () => {
  // 目前面板：提條角 326、Iris 296、Nicki 285、Celestara 291
  // Nicki 比 Celestara 慢 → 只把 Nicki 補到 292，前面維持原本速度。
  const speeds = orderSafeFloorSpeeds([
    { index: 0, order: 1, floor: null, current: 326 },
    { index: 1, order: 2, floor: 243, current: 296 },
    { index: 2, order: 3, floor: 244, current: 285 },
    { index: 3, order: 4, floor: 245, current: 291 },
  ], true);
  assert.equal(speeds.get(3), 291);
  assert.equal(speeds.get(2), 292);
  assert.equal(speeds.get(1), 296);
  assert.equal(speeds.get(0), 326);
});

check("接速：多隻提條的總和會降低後面的最低速度", () => {
  const single = followFloor({
    baseSpd: 107, extra: 184, leadPct: 0, targetTick: 6, ratePct: 7,
    opponentSpeed: 391, boostPct: 30, speedBuff: true, buffStartTick: 4,
  });
  assert.equal(single.panelSpd, 291);
  assert.equal(single.minSpeed, 291);
  assert.equal(single.minExtra, 184);
  assert.equal(single.met, true);

  // 兩隻提條合計 50%：同樣的面板速度會更輕鬆達標，最低速度下降
  const double = followFloor({
    baseSpd: 107, extra: 184, leadPct: 0, targetTick: 6, ratePct: 7,
    opponentSpeed: 391, boostPct: 50, speedBuff: true, buffStartTick: 4,
  });
  assert.ok(double.minSpeed < single.minSpeed);
  assert.equal(double.met, true);
});

check("接速：起手沒有下限，之後每隻都要贏過鏡像對手", () => {
  const plan = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 280 }, // 391 → T4
    { order: 2, baseSpd: 103, panelExtra: 188, boostPct: 30, speedBuff: true }, // 291
    { order: 3, baseSpd: 107, panelExtra: 184, boostPct: 30, speedBuff: true }, // 291
  ], 7);

  assert.equal(plan[0].position, 0);
  assert.equal(plan[0].panelTick, 4);
  assert.equal(plan[0].targetTick, null);
  assert.equal(plan[0].minSpeed, Infinity);
  assert.equal(plan[0].met, null);

  assert.equal(plan[1].anchorTick, 4);
  assert.equal(plan[1].targetTick, 5);
  assert.equal(plan[1].opponentSpeed, 391);
  assert.equal(Math.round(plan[1].opponentAb * 100) / 100, 136.85);
  assert.equal(plan[1].minSpeed, 289);
  assert.equal(Math.round(plan[1].myAb * 10) / 10, 138);
  assert.equal(plan[1].met, true);
  assert.equal(plan[1].panelTick, 5);

  assert.equal(plan[2].anchorTick, 5);
  assert.equal(plan[2].targetTick, 6);
  assert.equal(plan[2].opponentAb.toFixed(2), "164.22");
  assert.equal(plan[2].minSpeed, 291);
  assert.equal(plan[2].myAb.toFixed(3), "164.442");
  assert.equal(plan[2].met, true);
  // 兩隻都夠快，第一時間都是 T5；實際誰先出手由攻擊條 / 順序決定（見鏡像順序測試）
  assert.equal(plan[2].panelTick, 5);
  assert.equal(plan[2].effectiveTick, 5);
});

check("接速：速度隊長技以基礎速度計算，每隻可個別覆寫", () => {
  assert.equal(leadBonus(111, 0), 0);
  assert.equal(leadBonus(111, 30), 34); // 33.3 → 34
  assert.equal(leadBonus(103, 30), 31);
  assert.equal(leadBonus(107, 30), 33); // 32.1 → 33
  assert.equal(panelSpeed(111, 230, 30), 375);
  assert.equal(panelExtraFor(111, 375, 30), 230);
  assert.equal(panelExtraFor(103, 289, 30), 155);

  const plan = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 246, leadPct: 30 }, // 111 + 34 + 246 = 391 → T4
    { order: 2, baseSpd: 103, panelExtra: 155, leadPct: 30, boostPct: 30, speedBuff: true }, // 289
    { order: 3, baseSpd: 107, panelExtra: 184, leadPct: 0, boostPct: 30, speedBuff: true }, // 291（這隻不吃隊長技）
  ], 7);

  assert.equal(plan[0].leadPct, 30);
  assert.equal(plan[0].leadFlat, 34);
  assert.equal(plan[0].panelSpd, 391);
  assert.equal(plan[0].panelTick, 4);

  assert.equal(plan[1].leadFlat, 31);
  assert.equal(plan[1].panelSpd, 289);
  assert.equal(plan[1].minSpeed, 289);
  assert.equal(plan[1].met, true);
  assert.equal(plan[1].panelTick, 5);

  assert.equal(plan[2].leadPct, 0);
  assert.equal(plan[2].leadFlat, 0);
  assert.equal(plan[2].panelSpd, 291);
  assert.equal(plan[2].minSpeed, 291);
  assert.equal(plan[2].met, true);
});

check("接速：目標 Tick 依攻擊順序串接，不是用最早滿 100% 的 Tick", () => {
  // 風格 341 → T5；兩隻 291 都「最早」在 T5 滿 100%，但實際要接 T6、T7
  const plan = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 230 },
    { order: 2, baseSpd: 103, panelExtra: 188, boostPct: 30, speedBuff: true },
    { order: 3, baseSpd: 107, panelExtra: 184, boostPct: 30, speedBuff: true },
  ], 7);
  assert.equal(plan[0].panelTick, 5);
  assert.equal(plan[1].targetTick, 6);
  assert.equal(plan[1].panelTick, 5);
  assert.equal(plan[2].targetTick, 7);
  assert.equal(plan[1].minSpeed, 257);
  assert.equal(plan[2].minSpeed, 258);
  assert.equal(plan[1].met, true);
  assert.equal(plan[2].met, true);

  const steps = mirrorTimeline(plan, 7, 10);
  assert.deepEqual(steps.slice(0, 4).map((s) => [s.tick, s.team, s.index]), [
    [5, "ally", 0],
    [6, "ally", 1],
    [7, "ally", 2],
    [8, "opponent", 0],
  ]);
});

check("接速：面板速度、提條與實際出手 Tick", () => {
  const plan = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 130, tick: 0 }, // 241 → T6
    { order: 2, baseSpd: 111, panelExtra: 60, tick: 0, boostPct: 30, speedBuff: true, artifactPct: 20 }, // 171
  ], 7);
  assert.equal(plan[0].panelSpd, 241);
  assert.equal(plan[0].panelTick, 6);
  assert.equal(plan[0].targetTick, null);
  assert.equal(plan[0].minSpeed, Infinity);
  assert.equal(plan[0].effectiveTick, 6);
  assert.equal(plan[1].anchorTick, 6);
  assert.equal(plan[1].targetTick, 7);
  assert.equal(plan[1].panelSpd, 171);
  assert.equal(plan[1].opponentAb.toFixed(2), "118.09");
  assert.equal(plan[1].minSpeed, 171);
  assert.equal(plan[1].panelTick, 7);
  assert.equal(plan[1].met, true);
});

check("接速：第一隻沒有下限，面板速度與目標 Tick 二選一", () => {
  // 面板模式：即使有目標 Tick 也不採用；第一隻只決定起手 Tick
  const panelFirst = computeFollowPlan([
    { order: 1, mode: "panel", baseSpd: 111, panelExtra: 230, tick: 4 },
    { order: 2, mode: "panel", baseSpd: 111, panelExtra: 0, tick: 6, boostPct: 30, speedBuff: true },
  ], 7);
  assert.equal(panelFirst[0].panelSpd, 341);
  assert.equal(panelFirst[0].targetTick, null);
  assert.equal(panelFirst[0].minSpeed, Infinity);
  assert.equal(panelFirst[0].effectiveTick, 5);
  assert.equal(panelFirst[1].targetTick, 6);
  assert.equal(panelFirst[1].opponentSpeed, 341);
  assert.equal(panelFirst[1].minSpeed, 257);
  assert.equal(panelFirst[1].panelSpd, null);
  assert.equal(panelFirst[1].myAb, null);
  assert.equal(panelFirst[1].met, null);

  // Tick 模式：忽略面板速度，改用目標 Tick；鏡像對手速度可另外指定
  const tickFirst = computeFollowPlan([
    { order: 1, mode: "tick", baseSpd: 111, panelExtra: 230, tick: 4 },
    { order: 2, mode: "tick", baseSpd: 111, panelExtra: 130, tick: 0 },
  ], 7, { opponentSpeed: 300 });
  assert.equal(tickFirst[0].panelSpd, null);
  assert.equal(tickFirst[0].effectiveTick, 4);
  assert.equal(tickFirst[1].targetTick, 5);
  assert.equal(tickFirst[1].opponentSpeed, 300);
  assert.equal(tickFirst[1].minSpeed, 300);
  assert.equal(tickFirst[1].panelSpd, null);
  assert.equal(tickFirst[1].effectiveTick, 5);
});

check("接速：鏡像出手順序，對手插不進來", () => {
  const plan = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 280 },
    { order: 2, baseSpd: 103, panelExtra: 188, boostPct: 30, speedBuff: true },
    { order: 3, baseSpd: 107, panelExtra: 184, boostPct: 30, speedBuff: true },
  ], 7);
  const steps = mirrorTimeline(plan, 7, 8);
  assert.deepEqual(steps.slice(0, 4).map((s) => [s.tick, s.team, s.index]), [
    [4, "ally", 0],
    [5, "ally", 1],
    [6, "ally", 2],
    [7, "opponent", 0],
  ]);

  // 不夠快：對手風格 T5 就會插隊
  const slow = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 280 },
    { order: 2, baseSpd: 103, panelExtra: 155, boostPct: 30, speedBuff: true }, // 258
    { order: 3, baseSpd: 107, panelExtra: 151, boostPct: 30, speedBuff: true }, // 258
  ], 7);
  const slowSteps = mirrorTimeline(slow, 7, 6);
  const firstOpp = slowSteps.find((s) => s.team === "opponent");
  assert.deepEqual([firstOpp.tick, firstOpp.team, firstOpp.index], [5, "opponent", 0]);
  assert.equal(slow[1].met, false);
});

check("接速：速度強化與神器「速度增加效果」", () => {
  const arts = [
    { subs: [{ t: 206, v: 20 }, { t: 206, v: 10 }] },
    { subs: [{ t: 206, v: 15 }] },
  ];
  assert.equal(artifactSpeedBuffPct(arts), 35);
  assert.equal(artifactSpeedBuffPct([]), 0);

  const plan = computeFollowPlan([
    { order: 1, baseSpd: 111, panelExtra: 280, speedBuff: true, artifactPct: 20 }, // 391 → T4（起手不吃自己的 Buff）
    { order: 2, baseSpd: 107, panelExtra: 184, speedBuff: true, artifactPct: 20, boostPct: 30 }, // 291
  ], 7);
  assert.equal(plan[0].panelTick, 4);
  assert.equal(plan[0].buffPct, 0, "起手不會吃到自己的速度強化");
  assert.equal(plan[1].targetTick, 5);
  assert.equal(plan[1].buffPct, 36);
  assert.equal(plan[1].minSpeed, 285);
  assert.equal(plan[1].panelSpd, 291);
  assert.equal(plan[1].panelTick, 5);
  assert.equal(plan[1].met, true);
});

check("接速：鏡像模擬與 Tick 模擬一致（同速防守風格）", () => {
  const rate = 7;
  const mods = [];
  for (let tick = 5; tick <= 14; tick++) {
    mods.push({ id: `k-${tick}`, unitId: "kaito", tick, pct: 30 });
    mods.push({ id: `o-${tick}`, unitId: "orochi", tick, pct: 30 });
  }
  const units = [
    { id: "bernard", name: "BernardA", team: "blue", priority: 1, spd: 391 },
    { id: "kaito", name: "KaitoA", team: "blue", priority: 2, spd: 291 },
    { id: "orochi", name: "OrochiA", team: "blue", priority: 3, spd: 291 },
    { id: "dbernard", name: "BernardD", team: "red", priority: 1, spd: 391 },
    { id: "dkaito", name: "KaitoD", team: "red", priority: 2, spd: 291 },
    { id: "dorochi", name: "OrochiD", team: "red", priority: 3, spd: 291 },
  ];
  const sim = simulateAdvanced(
    units,
    rate,
    {
      boosts: [
        { id: "kb", unitId: "kaito", tick: 5, pct: 30 },
        { id: "ob", unitId: "orochi", tick: 5, pct: 30 },
      ],
      mods,
    },
    4,
    10,
  );
  // 同速時進攻方先動；之後風武士、風忍都在防守風格之前出手
  assert.deepEqual(sim.events.map((e) => [e.name, e.tick]), [
    ["BernardA", 4],
    ["KaitoA", 5],
    ["OrochiA", 6],
    ["BernardD", 7],
  ]);
});

check("runeSupply 依位置計算可用符文與鎖定", () => {
  const supply = runeSupply(teamRuneList, [900, 901, 902], [], []);
  assert.equal(supply.length, 6);
  assert.ok(supply.every((s) => s.slot >= 1 && s.slot <= 6));
  assert.ok(supply.every((s) => s.count === 8 && s.need === 3));

  const firstSlot1 = teamRuneList.find((r) => r.slot === 1);
  const locked = runeSupply(teamRuneList, [900, 901, 902], [], [firstSlot1.id]);
  const s1 = locked.find((s) => s.slot === 1);
  assert.equal(s1.count, 7, "鎖定且不屬於隊員的符文應被排除");
});

check("teamSetsOf / scoreTeam 與候選配裝一致", () => {
  const swift = teamRuneList.filter((r) => r.set === 3).slice(0, 4);
  const will = teamRuneList.filter((r) => r.set === 15).slice(0, 2);
  const byId = new Map(teamRuneList.map((r) => [r.id, r]));
  const sets = teamSetsOf([...swift, ...will].map((r) => r.id), byId, [{ set: 3, count: 4 }], false);
  assert.equal(sets[3], 4);
  assert.equal(sets[15], 2);

  const members = [mkTeamMember(900, { role: "speed", weight: 2 })];
  const score = scoreTeam(members, [
    { unitId: 900, runeIds: [], stats: { spd: 250, atk: 0, hp: 0, def: 0, cr: 0, cd: 0, res: 0, acc: 0 } },
  ]);
  assert.equal(score, 500, "scoreTeam = 權重 × 角色目標值");
});

/* ── 13b. RTA Deck（主屬性雙選 / 速度差） ─────── */
console.log("\n[13b] RTA Deck 配符（主屬性雙選、速度差）");

const rtaDeckCaseBase = { hp: 12000, atk: 700, def: 600, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
const rtaDeckCaseMember = (unitId, over = {}) => ({
  slotId: `rs_${unitId}`,
  unitId,
  master: 1000 + unitId,
  label: `RTA 測試 ${unitId}`,
  base: rtaDeckCaseBase,
  role: "speed",
  sets: [{ set: 3, count: 4 }, { set: 15, count: 2 }],
  mains: {},
  min: {},
  weight: 10,
  gap: 1,
  speedChain: true,
  ...over,
});

check("2/4/6 主屬性最多 2 個：mainAlternatives 會同時接受兩個主屬性", () => {
  // 複製一顆 2 號速度符文，改成體力% 主屬性，證明兩種都能進入候選
  const baseRune = teamRuneList.find((r) => r.slot === 2);
  const hpRune = {
    ...baseRune,
    id: 9_999_001,
    main: { t: 2, v: 63 },
  };
  const runes = [...teamRuneList, hpRune];
  const res = optimize({
    base: rtaDeckCaseBase,
    runes,
    required: [{ set: 3, count: 4 }, { set: 15, count: 2 }],
    min: {},
    max: {},
    bonus: teamBonus,
    pool: 8,
    allowEquipped: true,
    rta: true,
    maxNodes: 400_000,
    mainAlternatives: { 2: [8, 2] },
    topK: 20,
    objective: "spd",
  });
  assert.ok(res.topBuilds.length > 0, "應找到配裝");
  const byId = new Map(runes.map((r) => [r.id, r]));
  for (const build of res.topBuilds) {
    const slot2 = build.runeIds.map((id) => byId.get(id)).find((r) => r?.slot === 2);
    assert.ok(slot2, "每組都要有 2 號符文");
    assert.ok([8, 2].includes(slot2.main.t), `2 號主屬性 ${slot2.main.t} 不在允許清單`);
  }

  const onlyHp = optimize({
    base: rtaDeckCaseBase,
    runes,
    required: [{ set: 3, count: 4 }, { set: 15, count: 2 }],
    min: {},
    max: {},
    bonus: teamBonus,
    pool: 8,
    allowEquipped: true,
    rta: true,
    maxNodes: 400_000,
    mainAlternatives: { 2: [2] },
    topK: 10,
    objective: "spd",
  });
  assert.ok(onlyHp.topBuilds.length > 0, "指定單一主屬性時仍應找到配裝");
  for (const build of onlyHp.topBuilds) {
    const slot2 = build.runeIds.map((id) => byId.get(id)).find((r) => r?.slot === 2);
    assert.equal(slot2.main.t, 2, "指定體力% 時 2 號主屬性必須是體力%");
  }
});

check("RTA Deck：速度順序會套用速度差，且符文不重複", () => {
  const out = planRtaDeck({
    members: [
      rtaDeckCaseMember(900, { gap: 0 }),
      rtaDeckCaseMember(901, { gap: 1 }),
      rtaDeckCaseMember(902, { gap: 1 }),
    ],
    runes: teamRuneList,
    bonus: teamBonus,
    leaderPct: 0,
    gapMode: "at-least",
    pool: 7,
    topK: 20,
    maxNodes: 400_000,
    excludeRunes: [],
    lockedRunes: [],
  });
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  const members = out.members;
  assert.equal(members.length, 3);
  for (let i = 1; i < members.length; i++) {
    const diff = members[i - 1].stats.spd - members[i].stats.spd;
    assert.ok(diff >= 1, `第 ${i + 1} 隻要比前一隻慢至少 1 速（實際差 ${diff}）`);
  }
  const ids = members.flatMap((m) => m.runeIds);
  assert.equal(new Set(ids).size, ids.length, "30 隻共用符文庫時不可重複使用");
  for (const m of members) assert.equal(new Set(m.runeIds).size, 6, "每隻 6 顆符文");
});

check("RTA Deck：速度隊長會提高配出來的速度", () => {
  const make = (leaderPct) =>
    planRtaDeck({
      members: [rtaDeckCaseMember(900)],
      runes: teamRuneList,
      bonus: teamBonus,
      leaderPct,
      gapMode: "at-least",
      pool: 7,
      topK: 10,
      maxNodes: 400_000,
      excludeRunes: [],
      lockedRunes: [],
    });
  const noLead = make(0);
  const withLead = make(30);
  assert.equal(noLead.ok, true, noLead.ok ? "" : noLead.error);
  assert.equal(withLead.ok, true, withLead.ok ? "" : withLead.error);
  assert.ok(
    withLead.members[0].stats.spd > noLead.members[0].stats.spd,
    "速度隊長 +30% 應提高戰鬥速度",
  );
});

check("RTA Deck：搜尋失敗時沿用目前 RTA 配裝（神器固定值計入）", () => {
  const bySlot = new Map();
  for (const r of teamRuneList) if (!bySlot.has(r.slot)) bySlot.set(r.slot, r);
  const seedRunes = [1, 2, 3, 4, 5, 6].map((slot) => bySlot.get(slot));
  const bonus = { ...teamBonus, leadSpd: 0, useGuild: false, grind: true };
  const plain = statsForRunes(rtaDeckCaseBase, seedRunes, bonus, true, false);
  const artifact = {
    id: 1, type: 1, attr: 1, style: 0, occupied: 0,
    main: { t: 100, v: 1000 }, subs: [], level: 15, rank: 5,
  };
  const out = planRtaDeck({
    members: [
      rtaDeckCaseMember(900, {
        sets: [],
        mains: {},
        // 體力下限＝符文提供的體力 + 神器固定 1000
        min: { spd: plain.spd, hp: plain.hp + 1000 },
        seedRunes: seedRunes.map((r) => r.id),
        seedArtifacts: [artifact],
      }),
    ],
    runes: teamRuneList,
    bonus: teamBonus,
    leaderPct: 0,
    gapMode: "at-least",
    pool: 7,
    topK: 5,
    // 節點上限 0＝不進行搜尋，只能用目前配裝
    maxNodes: 0,
    excludeRunes: [],
    lockedRunes: [],
  });
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  const got = [...out.members[0].runeIds].sort((a, b) => a - b);
  const want = seedRunes.map((r) => r.id).sort((a, b) => a - b);
  assert.deepEqual(got, want, "應回傳目前的 RTA 符文");
  assert.ok(
    out.members[0].notes.some((n) => n.includes("沿用目前 RTA 配裝")),
    "結果應標註沿用目前配裝",
  );
});

check("RTA Deck：符文水準（eff）目標會挑效率最高的組合", () => {
  const run = (objective) =>
    optimize({
      base: rtaDeckCaseBase,
      runes: teamRuneList,
      required: [],
      min: {},
      max: {},
      bonus: teamBonus,
      pool: 8,
      allowEquipped: true,
      rta: true,
      maxNodes: 400_000,
      topK: 6,
      objective,
    });
  const bestEff = run("eff");
  assert.ok(bestEff.topBuilds.length > 0, "應找到配裝");
  for (let i = 1; i < bestEff.topBuilds.length; i++) {
    assert.ok(
      bestEff.topBuilds[i - 1].eff >= bestEff.topBuilds[i].eff,
      "eff 目標應依符文效率由高到低排序",
    );
  }
  const bestScore = run("score");
  assert.ok(
    bestEff.topBuilds[0].eff >= bestScore.topBuilds[0].eff,
    "eff 目標的最佳效率不應低於面板評分目標",
  );
});

/* ── 13c. RTA Deck 多重組合 ───────────────────── */
console.log("\n[13c] RTA Deck 多重組合（符文不重複、速度差、焦點優先次序）");

const rtaComboReq = (over = {}) => ({
  members: [
    rtaDeckCaseMember(900, { gap: 0, priority: 1, focus: [{ key: "spd", weight: 10, rank: 1 }, { key: "cr", weight: 10, rank: 2 }] }),
    rtaDeckCaseMember(901, { gap: 1, priority: 2, focus: [{ key: "spd", weight: 10, rank: 1 }, { key: "cr", weight: 10, rank: 2 }] }),
    rtaDeckCaseMember(902, { gap: 2, priority: 3, focus: [{ key: "spd", weight: 10, rank: 1 }, { key: "cr", weight: 10, rank: 2 }] }),
  ],
  runes: teamRuneList,
  bonus: teamBonus,
  leaderPct: 0,
  gapMode: "at-least",
  pool: 7,
  topK: 12,
  maxPlans: 12,
  maxNodes: 250_000,
  excludeRunes: [],
  lockedRunes: [],
  ...over,
});

check("RTA 組合：會產生多組可行組合，符文不重複且速度差符合", () => {
  const out = planRtaCombos(rtaComboReq());
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  assert.ok(out.plans.length > 1, `應產生多組組合（實際 ${out.plans.length}）`);
  const keys = new Set();
  for (const plan of out.plans) {
    assert.equal(plan.members.length, 3, "每組都要有 3 隻");
    const ids = plan.members.flatMap((m) => m.runeIds);
    assert.equal(ids.length, 18);
    assert.equal(new Set(ids).size, 18, "同一組組合內符文不可重複");
    assert.equal(plan.gapsOk, true, "速度差應符合設定");
    for (let i = 1; i < plan.members.length; i++) {
      assert.ok(
        plan.members[i - 1].stats.spd > plan.members[i].stats.spd,
        "後面的魔靈要比前一隻慢",
      );
    }
    keys.add(plan.members.map((m) => m.runeIds.join(",")).join("|"));
  }
  assert.equal(keys.size, out.plans.length, "每組組合都必須不同");
  assert.ok(out.candidates.every((n) => n > 1), "每隻都應有多組候選");
});

check("RTA 組合：優先次序高的魔靈會先拿到最高速符文（焦點速度優先）", () => {
  const members = [
    rtaDeckCaseMember(910, { speedChain: false, priority: 1, focus: [{ key: "spd", weight: 10, rank: 1 }] }),
    rtaDeckCaseMember(911, { speedChain: false, priority: 2, focus: [{ key: "spd", weight: 10, rank: 1 }] }),
    rtaDeckCaseMember(912, { speedChain: false, priority: 3, focus: [{ key: "spd", weight: 10, rank: 1 }] }),
  ];
  const out = planRtaCombos(rtaComboReq({ members, maxPlans: 6 }));
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  assert.ok(out.plans.length > 0);
  for (const plan of out.plans) {
    const [a, b, c] = plan.members;
    assert.ok(a.stats.spd >= b.stats.spd, "priority 1 的速度不應低於 priority 2");
    assert.ok(b.stats.spd >= c.stats.spd, "priority 2 的速度不應低於 priority 3");
  }
});

check("RTA 組合：只配 1 隻時也會列出多組候選配裝", () => {
  const base = rtaComboReq();
  const out = planRtaCombos({ ...base, members: [base.members[0]] });
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  assert.ok(out.plans.length > 1, `1 隻時應列出多組（實際 ${out.plans.length}）`);
  for (const plan of out.plans) {
    assert.equal(plan.members.length, 1);
    assert.equal(plan.members[0].runeIds.length, 6);
  }
  const keys = new Set(out.plans.map((p) => p.members[0].runeIds.join(",")));
  assert.equal(keys.size, out.plans.length, "每組配裝都不同");
});

check("RTA 組合：速度下限看面板速度（建築與隊長只加戰鬥速度）", () => {
  const base = rtaComboReq();
  const out = planRtaCombos({
    ...base,
    members: [{ ...base.members[0], min: { spd: 270 }, leaderPct: 24 }],
    bonus: { ...teamBonus, towerSpd: 15 },
    leaderPct: 24,
    maxPlans: 10,
  });
  assert.equal(out.ok, true, out.ok ? "" : out.error);
  assert.ok(out.plans.length > 0, "應找到符合面板下限的配裝");
  for (const plan of out.plans) {
    const m = plan.members[0];
    assert.ok(m.stats.panelSpd >= 270, `面板速度 ${m.stats.panelSpd} 應 ≥ 270`);
    assert.ok(m.stats.spd > m.stats.panelSpd, "戰鬥速度應高於面板速度（含建築與隊長）");
  }
});

check("RTA 面板下限：速度下限只比面板速度，不會把建築 / 隊長算進去", () => {
  const runes = [];
  for (let slot = 1; slot <= 6; slot++) {
    runes.push({
      id: 990000 + slot, slot, set: 10 + slot, grade: 6, rank: 5, level: 15, eff: 60,
      main: { t: 4, v: 10 }, prefix: { t: 0, v: 0 },
      subs: [{ t: 8, v: 15, g: 0 }], occupied: 0,
    });
  }
  const base = { hp: 12000, atk: 700, def: 600, spd: 100, cr: 15, cd: 50, res: 15, acc: 0 };
  const bonus = { ...teamBonus, towerSpd: 15, leadSpd: 24 };
  const run = (minSpd) =>
    optimize({
      base, runes, required: [], min: { spd: minSpd }, max: {}, bonus, pool: 6,
      allowEquipped: true, targetUnit: 0, rta: true, maxNodes: 100_000, topK: 5,
      objective: "eff", panelLimits: true,
    });
  // 面板速度 = 100 + 6×15 = 190；戰鬥速度 = 190 + ceil(100 × (15% + 24%)) = 229
  const ok = run(190);
  assert.ok(ok.topBuilds.length > 0, "面板 190 應配得出來");
  assert.equal(ok.topBuilds[0].stats.panelSpd, 190);
  assert.equal(ok.topBuilds[0].stats.spd, 229);
  const bad = run(191);
  assert.equal(bad.topBuilds.length, 0, "面板上限 190，下限 191 不應有結果（不能誤用戰鬥速度 229）");
});

check("RTA 組合：剛好差 N 速找不到時會回報可行的錯誤訊息", () => {
  const out = planRtaCombos(
    rtaComboReq({ gapMode: "exact", members: rtaComboReq().members.map((m, i) => ({ ...m, gap: i === 0 ? 0 : 999 })) }),
  );
  assert.equal(out.ok, false, "差距 999 速不可能成立");
  assert.ok(String(out.error).includes("速度差"), out.error);
});

/* ── 13d. 世界王：鎖定前 N 隻、只強化最尾 M 隻 ── */
console.log("\n[13d] 世界王：鎖定前 N 隻、只強化最尾 M 隻");

check("世界王公式：HP/16 + ATK + DEF + 4×(SPD+CR+CD+RES+ACC)", () => {
  const power = worldBossPower({
    hp: 16000, atk: 1000, def: 1000, spd: 100, cr: 100, cd: 100, res: 0, acc: 0, ehp: 0, tick: 1,
  });
  // 1000 + 1000 + 1000 + (100+100+100)*4 = 4200
  assert.equal(power, 4200);
  assert.equal(Math.round(4200 * WB_DAILY_PER_POWER), Math.round(4200 * 17.4));
});

check("世界王：鎖定前 2 隻後，最尾 2 隻會用可用符文提升且不碰鎖定裝備", () => {
  const mkRune = (id, unit, slot, strong) => ({
    rune_id: id,
    occupied_id: unit,
    slot_no: slot,
    set_id: slot <= 4 ? 3 : 15,
    class: 6, rank: 5, upgrade_curr: 15,
    pri_eff: [slot === 2 ? 8 : slot === 4 ? 9 : slot === 6 ? 2 : 4, slot === 2 ? 30 : slot === 6 ? 63 : slot === 4 ? 58 : 160],
    prefix_eff: [0, 0],
    sec_eff: strong
      ? [[2, 35, 0, 0], [8, 25, 0, 0], [4, 22, 0, 0]]
      : [[2, 4, 0, 0], [8, 2, 0, 0], [4, 3, 0, 0]],
  });
  const masters = [17011, 17411, 14611, 17012];
  const unitRunes = (unit, strong, baseId) =>
    [1, 2, 3, 4, 5, 6].map((slot) => mkRune(baseId + slot, unit, slot, strong));
  const freeStrong = [1, 2, 3, 4, 5, 6].map((slot) => mkRune(9000 + slot, 0, slot, true));
  const unitList = masters.map((master, i) => ({
    unit_id: 101 + i,
    unit_master_id: master,
    class: 6,
    unit_level: 40,
    runes: unitRunes(101 + i, i < 2, 1000 + i * 10),
  }));
  const raw = {
    unit_list: unitList,
    runes: [...unitList.flatMap((u) => u.runes), ...freeStrong],
    worldboss_used_unit: unitList.map((u) => u.unit_id),
    worldboss_status: { worldboss_id: 10667, hp_rate: 50, battle_end_time: "2026-12-02 08:15:00" },
    my_worldboss_ranking: { accumulate_damage: 12345678, ranking: 10, ranking_rate: 0.1 },
    my_worldboss_daily_battle_count: 3,
  };
  const p = parseAccountJSON(JSON.stringify(raw), "wb.json");
  assert.equal(p.error, undefined, p.error);
  assert.deepEqual(p.account.worldBoss?.usedUnits, [101, 102, 103, 104]);
  assert.equal(p.account.worldBoss?.accumulateDamage, 12345678);

  const plan = planWorldBossUpgrade(p.account, {
    unitIds: [101, 102, 103, 104],
    lockCount: 2,
    improveCount: 2,
    bonus: teamBonus,
    monsterOf: (id) => MONSTERS.find((m) => m.id === id),
  });
  assert.ok(plan, "應產出分析");
  assert.equal(plan.locked.length, 2);
  assert.equal(plan.upgrades.length, 2);
  assert.equal(plan.usedLockedRunes, 0, "不可使用鎖定魔靈的符文");
  assert.equal(plan.usedLockedArtifacts, 0);
  for (const u of plan.upgrades) assert.ok(u.afterPower >= u.beforePower);
  assert.ok(plan.improveAfter > plan.improveBefore, "最尾 2 隻應有提升");
  assert.ok(plan.runeSwaps > 0, "應有換符文建議");
  assert.ok(plan.dailyGain > 0);
});

/* ── 14. 儲存庫跨裝置合併 ─────────────────────── */
console.log("\n[14] 儲存庫跨裝置合併");
const libItem = (id, name, updatedAt) => ({ id, name, createdAt: 100, updatedAt });

check("同一 id：雲端較新會覆蓋本機（修改跨裝置同步）", () => {
  const local = [libItem("dk_1", "舊名稱", 100)];
  const remote = [libItem("dk_1", "手機改的新名稱", 200)];
  const r = mergeLibrary(local, remote, 150);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].name, "手機改的新名稱");
  assert.equal(r.changed, true);
  assert.equal(r.push, false, "雲端已是最新，不需要再上傳");
});

check("同一 id：本機較新會保留並上傳", () => {
  const local = [libItem("dk_1", "電腦剛改的", 300)];
  const remote = [libItem("dk_1", "雲端舊的", 200)];
  const r = mergeLibrary(local, remote, 150);
  assert.equal(r.items[0].name, "電腦剛改的");
  assert.equal(r.changed, false);
  assert.equal(r.push, true);
});

check("雲端獨有的項目會補進本機", () => {
  const r = mergeLibrary([], [libItem("dk_2", "手機新增", 200)], 150);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].id, "dk_2");
  assert.equal(r.changed, true);
  assert.equal(r.push, false);
});

check("上次同步後才新增的本機項目會保留並上傳", () => {
  const r = mergeLibrary([libItem("dk_3", "電腦新增", 300)], [], 200);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].id, "dk_3");
  assert.equal(r.push, true);
});

check("上次同步前就存在、雲端已刪除的本機項目會移除", () => {
  const r = mergeLibrary([libItem("dk_4", "手機已刪除", 100)], [], 200);
  assert.equal(r.items.length, 0, "不應把別台刪除的項目復活");
  assert.equal(r.changed, true);
  assert.equal(r.push, false);
});

check("第一次同步（沒有同步紀錄）保留全部本機資料", () => {
  const r = mergeLibrary([libItem("dk_5", "本機舊資料", 100)], [], 0);
  assert.equal(r.items.length, 1);
  assert.equal(r.push, true);
});

check("修改時間相同時保留本機，並回寫一次讓兩邊一致", () => {
  const r = mergeLibrary([libItem("dk_6", "本機", 200)], [libItem("dk_6", "雲端", 200)], 150);
  assert.equal(r.items[0].name, "本機");
  assert.equal(r.push, true);
});

/* ── 15. 據點戰錦標賽模擬器 ─────────────────────── */
console.log("\n[15] 據點戰錦標賽模擬器");

check("預設地圖：藍紅各 13 座、各 12 座連線、24 分/分", () => {
  const state = createSiegeState();
  const a = analyzeSiege(state.towers, state.stats);
  assert.equal(a.Blue.total, 13);
  assert.equal(a.Blue.towerTotal, 12);
  assert.equal(a.Blue.connectedTowers, 12);
  assert.equal(a.Blue.increment, 24);
  assert.equal(a.Red.connectedTowers, 12);
  assert.equal(a.Red.increment, 24);
  assert.equal(Object.keys(a.connected).length, 26);
});

check("換色後只保留同色連線路徑", () => {
  const towers = createSiegeTowers();
  towers.find((t) => t.id === 11).color = "Red";
  const a = analyzeSiege(towers);
  assert.equal(a.Blue.connectedTowers, 11, "11 被切掉後藍隊只剩 11 座");
  assert.equal(a.Blue.increment, 22);
  assert.equal(a.Red.connectedTowers, 12, "紅隊本營在另一半，不受影響");
  assert.equal(a.Red.increment, 24);
  assert.equal(a.connected[10], true, "10 還是從藍隊本營連得到");
  assert.equal(a.connected[8], true);
  assert.notEqual(a.connected[11], true, "11 雖然是紅隊，但連不到紅隊本營");

  const towers2 = createSiegeTowers();
  towers2.find((t) => t.id === 37).color = "Blue";
  const b = analyzeSiege(towers2);
  assert.equal(b.Red.connectedTowers, 11, "37 被切掉後紅隊只剩 11 座");
  assert.equal(b.Red.increment, 22);
  assert.equal(b.Blue.connectedTowers, 12, "藍隊本營在另一半，不受影響");
  assert.notEqual(b.connected[37], true, "37 連不到紅隊本營");
});

check("得分公式：13 座 +20、特殊塔每座 +10%", () => {
  assert.equal(siegeScoreIncrement(12), 24);
  assert.equal(siegeScoreIncrement(13), 46);
  assert.equal(siegeScoreIncrement(10, 2), 24);
  assert.equal(siegeScoreIncrement(0), 0);
});

check("勝利時間：20,000 分、∞ 與格式", () => {
  assert.equal(siegeSecondsToWin(0, 24), 50000);
  assert.equal(siegeSecondsToWin(20000, 24), Infinity);
  assert.equal(siegeSecondsToWin(0, 0), Infinity);
  assert.equal(formatSiegeDuration(50000), "13h 53m 20s");
  assert.equal(formatSiegeDuration(Infinity), "∞");
  assert.equal(formatSiegeDuration(900001), "∞");
});

check("匯出後可再匯入，並相容 SWGT 陣列格式", () => {
  const state = createSiegeState();
  state.stats.guildMatchScore = 12345;
  const t11 = state.towers.find((t) => t.id === 11);
  t11.color = "Red";
  t11.pingNumber = 3;
  t11.memo = '"主力"';
  const text = exportSiegeJSON(state);
  const parsed = JSON.parse(text);
  assert.ok(Array.isArray(parsed));
  assert.equal(parsed[0].source, "siegeTournamentSimulator");
  assert.equal(parsed[0].map_version, SIEGE_MAP_VERSION);

  const r = importSiegeJSON(text);
  assert.equal(r.ok, true);
  assert.equal(r.state.stats.guildMatchScore, 12345);
  const back = r.state.towers.find((t) => t.id === 11);
  assert.equal(back.color, "Red");
  assert.equal(back.pingNumber, 3);
  assert.equal(back.memo, "主力", "匯入時會移除雙引號");
});

check("舊版或缺少欄位的存檔會套用目前地圖並夾住數值", () => {
  const r = importSiegeJSON(JSON.stringify([{
    map_version: "2020-01-01",
    siege_map_data: [
      { id: 0, color: "Red" },
      { id: 1, color: "Blue", hpPercentage: 999, pingNumber: 9, memo: "x".repeat(200) },
    ],
    siegeMapStatsData: { guildMatchScore: 99999, oppGuild1MatchScore: -5 },
  }]));
  assert.equal(r.ok, true);
  assert.ok(r.warning.includes("2020-01-01"));
  assert.equal(r.state.towers.length, 26);
  const t1 = r.state.towers.find((t) => t.id === 1);
  assert.equal(t1.hpPercentage, 100);
  assert.equal(t1.pingNumber, 5);
  assert.equal(t1.memo.length, 100);
  assert.equal(r.state.stats.guildMatchScore, 20000);
  assert.equal(r.state.stats.oppGuild1MatchScore, 0);
  assert.equal(r.state.towers.find((t) => t.id === 0).color, "Red");
});

check("無效的 JSON 會回報錯誤", () => {
  assert.equal(importSiegeJSON("{").ok, false);
  assert.equal(importSiegeJSON(JSON.stringify({ foo: 1 })).ok, false);
});

check("劍數：0–4 記錄進度，5 自動爆塔", () => {
  const t4 = createSiegeTowers().find((t) => t.id === 4);
  assert.equal(t4.swords, 0);
  assert.equal(otherSiegeGuild("Blue"), "Red");
  assert.equal(siegeSwordOwner(t4), "Red");

  const progress = setTowerSwords(t4, 3);
  assert.equal(progress.swords, 3);
  assert.equal(progress.color, "Blue");
  assert.equal(progress.hpPercentage, 100);

  const captured = setTowerSwords(t4, 5);
  assert.equal(captured.swords, 0);
  assert.equal(captured.color, "Red", "5 劍會變成進攻方顏色");
  assert.equal(captured.hpPercentage, 100);
  assert.equal(captured.pingNumber, 0);
  assert.equal(captured.prohibit, false);

  const clamped = setTowerSwords(t4, 99);
  assert.equal(clamped.color, "Red", "超過 5 也視為爆塔");
  assert.equal(clamped.swords, 0);
  assert.equal(setTowerSwords(t4, -3).swords, 0);
});

check("匯出／匯入會保留劍數；5 劍存檔會直接爆塔", () => {
  const state = createSiegeState();
  state.towers.find((t) => t.id === 38).swords = 4;
  const text = exportSiegeJSON(state);
  const back = importSiegeJSON(text);
  assert.equal(back.ok, true);
  assert.equal(back.state.towers.find((t) => t.id === 38).swords, 4);

  const captured = importSiegeJSON(JSON.stringify([{
    siege_map_data: [{ id: 0, color: "Blue", swords: 5 }],
    siegeMapStatsData: {},
  }]));
  assert.equal(captured.ok, true);
  const hq = captured.state.towers.find((t) => t.id === 0);
  assert.equal(hq.color, "Red");
  assert.equal(hq.swords, 0);
  assert.equal(hq.hpPercentage, 0, "本營沒有 HP 條");

  const old = importSiegeJSON(JSON.stringify([{ siege_map_data: [{ id: 1, color: "Blue" }] }]));
  assert.equal(old.state.towers.find((t) => t.id === 1).swords, 0, "舊存檔沒有 swords 時預設 0");
});

check("圖鑑：技能條件（位置 / 效果 / 段數 / 冷卻）", () => {
  const skill = {
    id: 1,
    n: "Test Skill",
    slot: 2,
    hits: 2,
    aoe: true,
    passive: false,
    cool: 3,
    max: 5,
    f: "1.0*{ATK}",
    raw: "[]",
    sc: ["ATK"],
    up: 0,
    e: [28, 20],
    d: "Attacks all enemies and decreases their Defense.",
  };
  assert.equal(matchesSkill(skill, EMPTY_SKILL_FILTER), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, q: "decreases" }), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, q: "heal" }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, slot: 1 }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, slot: 2 }), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, kind: "passive" }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, aoe: "yes" }), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, aoe: "no" }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, effects: [28], effectMode: "any" }), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, effects: [28, 35], effectMode: "all" }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, effects: [28, 20], effectMode: "all" }), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, minHits: 3 }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, maxCool: 2 }), false);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, maxCool: 3 }), true);
  assert.equal(matchesSkill(skill, { ...EMPTY_SKILL_FILTER, scale: "DEF" }), false);
});

check("圖鑑：全魔靈索引與技能效果分組", () => {
  const lushen = MONSTERS.find((m) => m.name === "Lushen");
  assert.ok(lushen, "應找到 Lushen");
  const all = buildBestiary(SKILLS, MONSTERS);
  assert.equal(all.length, MONSTERS.length);
  const lushenEntry = all.find((e) => e.monster.id === lushen.id);
  assert.ok(lushenEntry && lushenEntry.skills.length >= 3);

  const stun = all.filter((e) =>
    e.skills.some((s) => matchesSkill(s, { ...EMPTY_SKILL_FILTER, effects: [28] })),
  );
  assert.ok(stun.length > 300, `Stun 魔靈數量應大於 300，實際 ${stun.length}`);

  const groups = effectGroups(SKILLS, MONSTERS);
  assert.ok(groups.some((g) => g.type === "Buff"));
  assert.ok(groups.some((g) => g.type === "Debuff"));
  const stunOption = groups.flatMap((g) => g.items).find((i) => i.name === "Stun");
  assert.ok(stunOption && stunOption.count > 300);
});

check("圖鑑：隊長技篩選（類型 / 範圍 / 屬性 / 數值）", () => {
  const lead = { id: 167, attr: "Attack Speed", amount: 33, area: "Arena", element: null };
  assert.equal(matchesLeader(lead, EMPTY_LEADER_FILTER), true);
  assert.equal(matchesLeader(null, EMPTY_LEADER_FILTER), true);
  assert.equal(matchesLeader(null, { ...EMPTY_LEADER_FILTER, only: true }), false);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, only: true }), true);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, attr: "Attack Speed" }), true);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, attr: "HP" }), false);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, area: "Arena" }), true);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, area: "Guild" }), false);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, element: -1 }), true);
  assert.equal(matchesLeader(lead, { ...EMPTY_LEADER_FILTER, element: 1 }), false);
  const fireLead = { ...lead, element: 2 };
  assert.equal(matchesLeader(fireLead, { ...EMPTY_LEADER_FILTER, element: 2 }), true);
  assert.equal(matchesLeader(fireLead, { ...EMPTY_LEADER_FILTER, element: -1 }), false);
  assert.equal(matchesLeader(fireLead, { ...EMPTY_LEADER_FILTER, minAmount: 34 }), false);
  assert.equal(matchesLeader(fireLead, { ...EMPTY_LEADER_FILTER, minAmount: 33 }), true);
  assert.equal(isLeaderFilterActive(EMPTY_LEADER_FILTER), false);
  assert.equal(isLeaderFilterActive({ ...EMPTY_LEADER_FILTER, only: true }), true);
});

check("圖鑑：隊長技資料（Lushen / 競技場速度隊長）", () => {
  const lushen = MONSTERS.find((m) => m.name === "Lushen");
  assert.ok(lushen?.lead, "Lushen 應有隊長技");
  assert.equal(lushen.lead.attr, "Attack Power");
  assert.equal(lushen.lead.amount, 33);
  assert.equal(lushen.lead.area, "Dungeon");

  const speedArena = MONSTERS.filter((m) =>
    matchesLeader(m.lead, { ...EMPTY_LEADER_FILTER, attr: "Attack Speed", area: "Arena" }),
  );
  assert.ok(speedArena.length > 10, `競技場速度隊長應超過 10 隻，實際 ${speedArena.length}`);
});

check("會員功能開放：預設 9 個頁面、後台只給管理員、匯入與設定永遠開放", () => {
  const defaults = [...DEFAULT_MEMBER_FEATURES];
  assert.deepEqual(defaults.sort(), [
    "bestiary", "builds", "decks", "follow-speed", "optimizer", "overview", "speedtick", "summonlog", "team-opt",
  ].sort());
  const keys = MEMBER_FEATURE_CATALOG.map((f) => f.key);
  for (const key of defaults) assert.ok(keys.includes(key), `${key} 應在後台可開關清單`);
  assert.ok(!keys.includes("admin") && !keys.includes("import") && !keys.includes("settings"));
  // 會員：預設開放清單
  for (const key of defaults) assert.equal(canUseFeature(key, false, defaults), true, `${key} 預設應開放`);
  assert.equal(canUseFeature("runes", false, defaults), false);
  assert.equal(canUseFeature("rta", false, defaults), false);
  assert.equal(canUseFeature("admin", false, defaults), false);
  // 後台加開 / 關閉
  assert.equal(canUseFeature("runes", false, [...defaults, "runes"]), true);
  assert.equal(canUseFeature("overview", false, []), false);
  assert.equal(canUseFeature("admin", false, [...keys, "admin"]), false);
  // 核心頁面永遠開放；管理員全開、後台只給管理員
  assert.equal(canUseFeature("import", false, []), true);
  assert.equal(canUseFeature("settings", false, []), true);
  assert.equal(canUseFeature("runes", true, []), true);
  assert.equal(canUseFeature("admin", true, []), true);
  // 清單正規化：只留可開關頁面、去重；非陣列回預設
  assert.deepEqual(normalizeMemberFeatures(["overview", "bogus", "overview", 3, "runes"]), ["overview", "runes"]);
  assert.deepEqual(normalizeMemberFeatures([]), []);
  assert.deepEqual([...normalizeMemberFeatures("bad")].sort(), defaults);
  assert.deepEqual([...normalizeMemberFeatures(undefined)].sort(), defaults);
});

check("存檔上傳限制：只限公會 -惡魔卡普拉-、JSON 匯出時間 14 天內", () => {
  assert.equal(REQUIRED_GUILD, "-惡魔卡普拉-");
  assert.equal(SAVE_MAX_AGE_DAYS, 14);
  assert.equal(guildAllowed("-惡魔卡普拉-"), true);
  assert.equal(guildAllowed(" -惡魔卡普拉- "), true);
  assert.equal(guildAllowed("其他公會"), false);
  assert.equal(guildAllowed(""), false);
  const now = 1_800_000_000;
  // 13 天前：有效；剛好 14 天：有效；14 天多 1 秒：失效
  assert.equal(checkSaveFreshness(now - 13 * 86400, now * 1000).ok, true);
  assert.equal(checkSaveFreshness(now - 14 * 86400, now * 1000).ok, true);
  const old = checkSaveFreshness(now - 14 * 86400 - 1, now * 1000);
  assert.equal(old.ok, false);
  assert.ok(old.message?.includes("14 天"));
  // 沒有時間或時間異常：失效
  assert.equal(checkSaveFreshness(undefined, now * 1000).ok, false);
  assert.equal(checkSaveFreshness(null, now * 1000).ok, false);
  assert.equal(checkSaveFreshness(now + 2 * 86400, now * 1000).ok, false);
  // parser 會從 tvalue 取出 savedAt 與 guild
  const parsed = parseAccountJSON(JSON.stringify({
    wizard_info: { wizard_id: 12345, wizard_name: "測試" },
    guild: { guild_info: { name: "-惡魔卡普拉-" } },
    unit_list: [],
    runes: [{
      rune_id: 1, slot_no: 1, set_id: 1, class: 6, rank: 5, upgrade_curr: 15,
      pri_eff: [1, 100], prefix_eff: [0, 0], sec_eff: [],
    }],
    tvalue: 1797987230,
  }), "policy.json");
  assert.equal(parsed.error, undefined, parsed.error);
  assert.equal(parsed.account?.savedAt, 1797987230);
  assert.equal(parsed.account?.guild, "-惡魔卡普拉-");
});

check("一鍵配隊目標：攻擊 / 防禦 / 體力", () => {
  const stats = { hp: 30000, atk: 2000, def: 1500, spd: 200, cr: 100, cd: 200, res: 100, acc: 50 };
  assert.equal(objectiveOf(stats, "atk"), 2000);
  assert.equal(objectiveOf(stats, "def"), 1500);
  assert.equal(objectiveOf(stats, "hp"), 30000);
});

console.log("\n[16] 精魔建議（寶石變換）");

/** 測試用符文：預設 6★ +15、套裝 3、位置 2（主屬性體力%） */
function mkEnchantRune(id, subs, extra = {}) {
  return {
    id,
    set: 3,
    slot: 2,
    grade: 6,
    level: 15,
    main: { t: 2, v: 63 },
    prefix: { t: 0, v: 0 },
    subs: subs.map(([t, v, gem = 0]) => ({ t, v, g: 0, gem })),
    occupied: 0,
    ancient: false,
    locked: false,
    eff: 0,
    effMax: 100,
    ...extra,
  };
}

/** 輔助符：速度 10、體力% 12、防禦% 12、效果抵抗 10，四條全滿才符合 */
const SUPPORT_RULE = {
  id: "tag-support-test",
  name: "輔助符",
  sets: [],
  stats: [
    { t: 8, min: 10 },
    { t: 2, min: 12 },
    { t: 6, min: 12 },
    { t: 11, min: 10 },
  ],
  minMatch: 4,
  enabled: true,
};

check("只差一條屬性時，會建議把多餘的副屬性換成缺少的屬性", () => {
  // 速 / 體% / 防% / 爆率% → 爆率% 換抗性就符合輔助符
  const rune = mkEnchantRune(8101, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
  ]);
  const list = analyzeEnchant([rune], [SUPPORT_RULE]);
  assert.equal(list.length, 1);
  assert.equal(list[0].rune.id, 8101);
  assert.equal(list[0].options.length, 1);
  const opt = list[0].options[0];
  assert.equal(opt.fromT, 9, "被換掉的是爆率");
  assert.equal(opt.fromIndex, 3);
  assert.equal(opt.toT, 11, "換成效果抵抗");
  assert.equal(opt.toValue, gemMaxValue(11, false));
  assert.equal(opt.rules[0].name, "輔助符");
  assert.ok(opt.effAfter > 0);
  assert.ok(typeof opt.scoreAfter === "number");
  assert.deepEqual(list[0].ruleIds, ["tag-support-test"]);
});

check("已經符合分類的符文不會列入", () => {
  const rune = mkEnchantRune(8102, [
    [8, 15],
    [2, 20],
    [6, 20],
    [11, 12],
  ]);
  assert.equal(analyzeEnchant([rune], [SUPPORT_RULE]).length, 0);
});

check("差兩條以上、或門檻超過寶石上限時不列入", () => {
  // 只符合速度與體力%，差兩條
  const short = mkEnchantRune(8103, [
    [8, 15],
    [2, 20],
    [9, 10],
    [10, 10],
  ]);
  assert.equal(analyzeEnchant([short], [SUPPORT_RULE]).length, 0);

  // 抗性門檻 20，但 6★ 傳說寶石最多只有 11
  const tooHigh = {
    ...SUPPORT_RULE,
    id: "tag-res20",
    stats: SUPPORT_RULE.stats.map((s) => (s.t === 11 ? { t: 11, min: 20 } : s)),
  };
  const rune = mkEnchantRune(8104, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
  ]);
  assert.equal(analyzeEnchant([rune], [tooHigh]).length, 0);
});

check("不能蓋掉數值不足的同一條副屬性，也不能換成主屬性", () => {
  // 已經有抗性 5（不足 10），寶石不能把抗性換成抗性
  const lowRes = mkEnchantRune(8105, [
    [8, 15],
    [2, 20],
    [6, 20],
    [11, 5],
  ]);
  assert.equal(analyzeEnchant([lowRes], [SUPPORT_RULE]).length, 0);

  // 缺速度，但速度是主屬性（slot 2），不能換成速度
  const speedRule = {
    id: "tag-speed-test",
    name: "速度符",
    sets: [],
    stats: [
      { t: 8, min: 10 },
      { t: 2, min: 12 },
    ],
    minMatch: 2,
    enabled: true,
  };
  const mainSpd = mkEnchantRune(
    8106,
    [
      [6, 20],
      [11, 20],
      [9, 10],
      [10, 10],
    ],
    { main: { t: 8, v: 30 } },
  );
  assert.equal(analyzeEnchant([mainSpd], [speedRule]).length, 0);

  // 固有屬性（prefix）是速度時也不能再換成速度
  const prefixSpd = mkEnchantRune(
    8107,
    [
      [6, 20],
      [11, 20],
      [9, 10],
      [10, 10],
    ],
    { prefix: { t: 8, v: 5 } },
  );
  assert.equal(analyzeEnchant([prefixSpd], [speedRule]).length, 0);
});

check("位置不可能出現的屬性不會建議：1 號位沒有防禦%、3 號位沒有攻擊%", () => {
  // 輔助符需要防禦% 12；1 號位即使只差這一條也不能精魔
  const slot1 = mkEnchantRune(8116, [[8, 15], [2, 20], [11, 10], [9, 10]], {
    slot: 1,
    main: { t: 3, v: 160 },
  });
  assert.equal(slotAllowsStat(1, 6), false);
  assert.equal(slotAllowsStat(1, 5), false);
  assert.equal(slotAllowsStat(1, 4), true, "1 號位可以有攻擊力%");
  assert.equal(analyzeEnchant([slot1], [SUPPORT_RULE]).length, 0);

  // 同樣的副屬性放在 2 號位，就可以把暴率換成防禦%
  const slot2 = mkEnchantRune(8117, [[8, 15], [2, 20], [11, 10], [9, 10]]);
  const list = analyzeEnchant([slot2], [SUPPORT_RULE]);
  assert.equal(list.length, 1);
  assert.equal(list[0].options[0].toT, 6);

  // 3 號位沒有攻擊力 / 攻擊力%，1 號位可以
  const atkRule = {
    id: "tag-atk-slot-test",
    name: "攻擊符",
    sets: [],
    stats: [
      { t: 4, min: 12 },
      { t: 2, min: 12 },
    ],
    minMatch: 2,
    enabled: true,
  };
  assert.equal(slotAllowsStat(3, 4), false);
  assert.equal(slotAllowsStat(3, 3), false);
  assert.equal(slotAllowsStat(3, 6), true, "3 號位可以有防禦力%");
  const slot3 = mkEnchantRune(8118, [[2, 20], [11, 10], [8, 10], [9, 10]], {
    slot: 3,
    main: { t: 5, v: 160 },
  });
  assert.equal(analyzeEnchant([slot3], [atkRule]).length, 0);
  const slot1Atk = mkEnchantRune(8119, [[2, 20], [11, 10], [8, 10], [9, 10]], {
    slot: 1,
    main: { t: 3, v: 160 },
  });
  assert.equal(analyzeEnchant([slot1Atk], [atkRule]).length, 1, "1 號位可以有攻擊力%");
});

check("已用寶石轉過的符文，只能再轉同一條副屬性", () => {
  // 第 5 條（固定攻擊）是寶石轉出來的；其他條沒用過寶石，但也不能再轉
  const rune = mkEnchantRune(8108, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
    [3, 20, 1],
  ]);
  const list = analyzeEnchant([rune], [SUPPORT_RULE]);
  assert.equal(list.length, 1);
  assert.equal(list[0].options.length, 1, "只有寶石那一條能被替換");
  const opt = list[0].options[0];
  assert.equal(opt.fromIndex, 4);
  assert.equal(opt.alreadyGem, true);
  assert.equal(opt.toT, 11);
});

check("停用的分類不列入", () => {
  const rune = mkEnchantRune(8109, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
  ]);
  assert.equal(analyzeEnchant([rune], [{ ...SUPPORT_RULE, enabled: false }]).length, 0);
});

check("projectRune 只換掉指定副屬性，遠古寶石上限較高", () => {
  const rune = mkEnchantRune(8110, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
  ]);
  const after = projectRune(rune, 3, 11, gemMaxValue(11, false));
  assert.equal(after.subs.length, 4);
  assert.deepEqual(after.subs[3], { t: 11, v: 11, g: 0, gem: 1 });
  assert.equal(after.subs[0].t, 8, "其他副屬性不變");
  assert.equal(rune.subs[3].t, 9, "不會改到原本的符文");
  assert.ok(gemMaxValue(2, true) > gemMaxValue(2, false));
  assert.equal(gemMaxValue(99, false), 0);

  const ground = projectRune(rune, 3, 2, gemMaxValue(2, false), enchantGrindMax(2, false));
  assert.deepEqual(ground.subs[3], { t: 2, v: 13, g: 10, gem: 1 });
  assert.equal(enchantGrindMax(9), 0, "暴率不能精煉");
  assert.ok(enchantGrindMax(2, true) > enchantGrindMax(2, false));
});

check("精魔後再精煉可補到門檻；關閉精煉假設則不列", () => {
  // 極限輸出符：攻擊力% 20、暴傷 20，兩條符合；把雜屬性換成攻擊力% 13＋精煉 10 = 23
  const rule = {
    id: "tag-atk20",
    name: "攻擊符",
    sets: [],
    stats: [
      { t: 4, min: 20 },
      { t: 10, min: 20 },
    ],
    minMatch: 2,
    enabled: true,
  };
  const rune = mkEnchantRune(8114, [
    [10, 21],
    [9, 5],
    [2, 10],
    [11, 5],
  ]);
  const list = analyzeEnchant([rune], [rule]);
  assert.equal(list.length, 1);
  const opt = list[0].options[0];
  assert.equal(opt.toT, 4);
  assert.equal(opt.toGem, 13);
  assert.equal(opt.toGrind, 10);
  assert.equal(opt.toValue, 23);
  assert.equal(opt.alreadyGem, false);
  assert.equal(
    analyzeEnchant([rune], [rule], undefined, { includeGrind: false }).length,
    0,
    "只算寶石 13 未達門檻 20",
  );

  // 抵抗不能精煉：就算開啟精煉假設，20 的門檻仍然補不到
  const resRule = {
    ...rule,
    id: "tag-res20",
    stats: [
      { t: 11, min: 20 },
      { t: 10, min: 20 },
    ],
  };
  const noRes = mkEnchantRune(8115, [
    [10, 21],
    [9, 5],
    [2, 10],
    [3, 10],
  ]);
  assert.equal(analyzeEnchant([noRes], [resRule]).length, 0);
});

check("精魔後效率可以超過 100%（高骰＋精煉不設上限）", () => {
  const rule = {
    id: "tag-over100",
    name: "超百測試",
    sets: [],
    stats: [
      { t: 2, min: 12 },
      { t: 6, min: 12 },
      { t: 8, min: 10 },
      { t: 9, min: 9 },
    ],
    minMatch: 4,
    enabled: true,
  };
  // 體% 40+10、防% 40+10、速 30+5、抵抗 5 → 把抵抗換成暴率 9，效率會超過 100%
  const rune = mkEnchantRune(8113, [
    [2, 40],
    [6, 40],
    [8, 30],
    [11, 5],
  ]);
  rune.subs[0].g = 10;
  rune.subs[1].g = 10;
  rune.subs[2].g = 5;

  const list = analyzeEnchant([rune], [rule]);
  assert.equal(list.length, 1);
  const opt = list[0].options[0];
  assert.equal(opt.toT, 9);
  assert.ok(opt.effAfter > 100, `精魔後效率應超過 100%，實際 ${opt.effAfter}`);
});

check("效率 / 分數可雙向排序", () => {
  const high = mkEnchantRune(8111, [
    [8, 20],
    [2, 30],
    [6, 30],
    [9, 15],
  ]);
  const low = mkEnchantRune(8112, [
    [8, 10],
    [2, 13],
    [6, 13],
    [9, 5],
  ]);
  const list = analyzeEnchant([low, high], [SUPPORT_RULE]);
  assert.equal(list.length, 2);
  const highTarget = list.find((t) => t.rune.id === 8111);
  const lowTarget = list.find((t) => t.rune.id === 8112);
  assert.ok(highTarget && lowTarget);
  assert.ok(highTarget.bestEff > lowTarget.bestEff, "測試資料的前提：8111 效率較高");

  const desc = sortEnchantTargets(list, "eff-desc");
  assert.equal(desc[0].rune.id, 8111);
  const asc = sortEnchantTargets(list, "eff-asc");
  assert.equal(asc[0].rune.id, 8112);
  const scoreDesc = sortEnchantTargets(list, "score-desc");
  assert.ok(scoreDesc[0].bestScore >= scoreDesc[1].bestScore);
  const scoreAsc = sortEnchantTargets(list, "score-asc");
  assert.ok(scoreAsc[0].bestScore <= scoreAsc[1].bestScore);
});

/* ── 分數模式（精魔＋精煉到上限） ── */

check("maxGrindRune 只把可精煉的副屬性拉到上限", () => {
  const rune = mkEnchantRune(8204, [
    [8, 10],
    [2, 13],
    [9, 5],
    [11, 6],
  ]);
  const out = maxGrindRune(rune);
  assert.equal(out.subs[0].g, grindMax(8, false));
  assert.equal(out.subs[1].g, grindMax(2, false));
  assert.equal(out.subs[2].g, 0, "暴率不能精煉");
  assert.equal(out.subs[3].g, 0, "抵抗不能精煉");
  assert.equal(rune.subs[0].g, 0, "不會改到原本的符文");
});

check("分數模式：MAX＝精魔＋其他可精煉副屬性拉到上限", () => {
  const rune = mkEnchantRune(8201, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
  ]);
  const list = analyzeEnchantScore([rune]);
  assert.equal(list.length, 1);
  const t = list[0];
  assert.equal(t.scoreNow, 183, "目前分數（尚未精煉）");
  assert.equal(t.maxNow, 250, "只把可精煉副屬性拉滿就 250 分");
  // 把暴率換成攻擊力% 13＋精煉 10 = 23，分數會再往上
  assert.ok(t.best, "應該有比純精煉更高的精魔方式");
  assert.equal(t.best.fromT, 9);
  assert.equal(t.best.toT, 4);
  assert.equal(t.best.toValue, 23);
  assert.equal(t.maxScore, 274);
  assert.ok(
    t.options.every((o) => o.scoreAfter > t.maxNow),
    "選項只列出比純精煉更高的組合",
  );
  assert.ok(t.best.grindPlan.length > 0, "要列出其他副屬性精煉到上限");
});

check("分數模式：精魔不會更高時 best 為 undefined", () => {
  const rune = mkEnchantRune(8203, [
    [8, 30],
    [2, 40],
    [6, 40],
    [9, 30],
  ]);
  const t = analyzeEnchantScore([rune])[0];
  assert.equal(t.scoreNow, 400);
  assert.equal(t.best, undefined);
  assert.equal(t.maxScore, t.maxNow, "MAX 就是精煉到上限");
});

check("分數模式：遠古符文用遠古寶石，MAX 更高", () => {
  const subs = [
    [8, 10],
    [2, 13],
    [11, 10],
    [9, 5],
  ];
  const normal = analyzeEnchantScore([mkEnchantRune(8202, subs)])[0];
  const ancient = analyzeEnchantScore([mkEnchantRune(8202, subs, { ancient: true })])[0];
  assert.ok(ancient.maxScore > normal.maxScore, "遠古寶石上限較高");
  assert.ok(ancient.scoreNow >= normal.scoreNow);
});

check("分數模式：不會轉出該位置不可能出現的屬性", () => {
  const rune = mkEnchantRune(8205, [
    [8, 10],
    [2, 13],
    [11, 10],
    [9, 5],
  ], { slot: 1 });
  const t = analyzeEnchantScore([rune])[0];
  assert.ok(t.options.length > 0);
  assert.ok(
    t.options.every((o) => o.toT !== 5 && o.toT !== 6),
    "1 號位不會出現防禦力 / 防禦力%",
  );
});

check("分數模式：MAX 分數可排序", () => {
  const big = mkEnchantRune(8201, [
    [8, 15],
    [2, 20],
    [6, 20],
    [9, 10],
  ]);
  const small = mkEnchantRune(8202, [
    [8, 10],
    [2, 13],
    [11, 10],
    [9, 5],
  ]);
  const list = analyzeEnchantScore([small, big]);
  const desc = sortEnchantScoreTargets(list, "max-desc");
  assert.equal(desc[0].rune.id, 8201);
  const nowDesc = sortEnchantScoreTargets(list, "now-desc");
  assert.ok(nowDesc[0].scoreNow >= nowDesc[1].scoreNow);
  const gainDesc = sortEnchantScoreTargets(list, "gain-desc");
  assert.ok(gainDesc[0].gain >= gainDesc[1].gain);
  assert.equal(ENCHANT_SCORE_SORTS.length, 4);
});

/* ── 持有精煉石＋精魔石素材 ── */

check("寶石素材：同套裝 / 無形 / 遠古的使用規則", () => {
  const rune = mkEnchantRune(8301, [[8, 15], [2, 20], [6, 20], [9, 10]]);
  const ancient = mkEnchantRune(8301, [[8, 15], [2, 20], [6, 20], [9, 10]], { ancient: true });
  const normal = { set: 3, stat: 11, grade: 5, ancient: false, immemorial: false, amount: 1 };
  const wrongSet = { ...normal, set: 15 };
  const immemorial = { ...normal, immemorial: true, set: 99 };
  const ancientGem = { ...normal, ancient: true };
  assert.equal(gemFitsRune(rune, normal), true, "同套裝一般寶石可用");
  assert.equal(gemFitsRune(rune, wrongSet), false, "不同套裝不可用");
  assert.equal(gemFitsRune(rune, immemorial), true, "無形寶石可用在任何一般符文");
  assert.equal(gemFitsRune(rune, ancientGem), false, "一般符文不能用遠古寶石");
  assert.equal(gemFitsRune(ancient, ancientGem), true, "遠古符文用遠古寶石");
  assert.equal(gemFitsRune(ancient, immemorial), false, "遠古符文不能用無形寶石");
  assert.equal(gemFitsRune(ancient, normal), false, "遠古符文不能用一般寶石");
  assert.equal(gemFitsRune(rune, { ...normal, amount: 0 }), false, "數量為 0 不算持有");
});

check("寶石素材：只比對屬性，等級高的優先並顯示持有文字", () => {
  const rune = mkEnchantRune(8302, [[8, 15], [2, 20], [6, 20], [9, 10]]);
  const gems = [
    { set: 3, stat: 8, grade: 2, ancient: false, immemorial: false, amount: 4 },
    { set: 3, stat: 11, grade: 3, ancient: false, immemorial: false, amount: 1 },
    { set: 3, stat: 11, grade: 5, ancient: false, immemorial: false, amount: 2 },
  ];
  assert.equal(matchingEnchantGems(rune, 11, gems).length, 2);
  assert.equal(matchingEnchantGems(rune, 11, gems)[0].grade, 5, "傳說排在稀有前面");
  assert.equal(matchingEnchantGems(rune, 12, gems).length, 0, "命中寶石不在手上");
  assert.match(heldGemLabel(rune, 11, gems), /效果抵抗寶石 ×2（傳說）/);
  assert.equal(heldGemLabel(rune, 12, gems), "");
});

check("持有素材：分類模式要寶石＋磨石都持有（可精煉的目標屬性）", () => {
  // 缺防禦力%（可精煉），所以需要同套裝的防禦%寶石＋磨石
  const rune = mkEnchantRune(8303, [[8, 15], [2, 20], [9, 10], [11, 12]]);
  const t = analyzeEnchant([rune], [SUPPORT_RULE])[0];
  assert.ok(t, "應該有精魔候選");
  assert.equal(t.options[0].toT, 6);
  assert.ok(t.options[0].toGrind > 0, "防禦力% 需要磨石");
  const gem = { set: 3, stat: 6, grade: 5, ancient: false, immemorial: false, amount: 1 };
  const stone = { set: 3, stat: 6, grade: 5, ancient: false, immemorial: false, amount: 2 };
  assert.equal(filterEnchantByStock(t, { gems: [gem], grindstones: [] }), null, "只有寶石、沒有磨石，不列入");
  assert.equal(filterEnchantByStock(t, { gems: [], grindstones: [stone] }), null, "只有磨石、沒有寶石，不列入");
  const kept = filterEnchantByStock(t, { gems: [gem], grindstones: [stone] });
  assert.ok(kept, "兩種素材都有才保留");
  assert.equal(kept.options.length, 1);
  assert.equal(kept.bestEff, t.bestEff);
  assert.deepEqual(kept.ruleIds, t.ruleIds);
  assert.match(
    heldMaterialsLabel(rune, 6, t.options[0].toGrind, { gems: [gem], grindstones: [stone] }),
    /防禦力%寶石 ×1（傳說 \+13） · .*防禦力%磨石 ×2（傳說 \+10）/,
    "卡片要同時顯示寶石與磨石",
  );
});

check("持有素材：不能精煉的目標屬性只需要寶石", () => {
  const rune = mkEnchantRune(8306, [[8, 15], [2, 20], [6, 20], [9, 10]]);
  const t = analyzeEnchant([rune], [SUPPORT_RULE])[0];
  assert.equal(t.options[0].toT, 11, "抵抗不能精煉");
  assert.equal(t.options[0].toGrind, 0);
  const gem = { set: 3, stat: 11, grade: 4, ancient: false, immemorial: false, amount: 3 };
  const kept = filterEnchantByStock(t, { gems: [gem], grindstones: [] });
  assert.ok(kept, "抵抗只需要寶石，不需要磨石");
  assert.doesNotMatch(heldMaterialsLabel(rune, 11, 0, { gems: [gem], grindstones: [] }), /磨石/);
  const wrong = { set: 3, stat: 12, grade: 5, ancient: false, immemorial: false, amount: 1 };
  assert.equal(filterEnchantByStock(t, { gems: [wrong], grindstones: [] }), null, "手上只有命中寶石，不能用於抵抗候選");
});

check("持有素材：分數模式要寶石＋磨石都持有，且仍高於純精煉", () => {
  const rune = mkEnchantRune(8304, [[8, 15], [2, 20], [6, 20], [9, 10]]);
  const t = analyzeEnchantScore([rune])[0];
  assert.ok(t.best);
  assert.ok(t.best.toGrind > 0, "最佳方式為攻擊力%，需要磨石");
  const gem = { set: 3, stat: t.best.toT, grade: 5, ancient: false, immemorial: false, amount: 2 };
  const stone = { set: 3, stat: t.best.toT, grade: 5, ancient: false, immemorial: false, amount: 2 };
  assert.equal(filterEnchantScoreByStock(t, { gems: [gem], grindstones: [] }), null, "缺磨石不列入");
  const kept = filterEnchantScoreByStock(t, { gems: [gem], grindstones: [stone] });
  assert.ok(kept);
  assert.equal(kept.maxScore, maxScoreWithEnchantStock(t, { gems: [gem], grindstones: [stone] }), "顯示持有素材可達分數");
  assert.ok(kept.maxScore <= t.maxScore, "只持有一種磨石時不會高於傳說上限的 MAX");
  assert.equal(kept.gain, kept.maxScore - kept.scoreNow);
  const wrong = { set: 3, stat: 11, grade: 5, ancient: false, immemorial: false, amount: 2 };
  assert.equal(filterEnchantScoreByStock(t, { gems: [wrong], grindstones: [stone] }), null, "最佳方式沒有對應寶石就排除");
  const noEnchant = analyzeEnchantScore([mkEnchantRune(8305, [[8, 30], [2, 40], [6, 40], [9, 30]])])[0];
  assert.equal(filterEnchantScoreByStock(noEnchant, { gems: [gem], grindstones: [stone] }), null, "不用精魔的候選不列入素材清單");
});

check("寶石等級數值：傳說等於現有上限，等級越低上限越低", () => {
  assert.equal(gemStoneMax(2, 5, false), gemMaxValue(2, false));
  assert.equal(gemStoneMax(8, 5, true), gemMaxValue(8, true));
  assert.equal(gemStoneMax(2, 3, false), 9, "稀有體力%寶石 +9");
  assert.ok(gemStoneMax(2, 3, false) < gemStoneMax(2, 5, false));
  assert.equal(gemStoneMax(11, 5, false), 11);
});

check("持有素材數值：只算套裝、屬性正確的最高等級素材", () => {
  const rune = mkEnchantRune(8307, [[8, 15], [2, 20], [6, 20], [9, 10]]);
  const stock = {
    gems: [
      { set: 3, stat: 2, grade: 3, ancient: false, immemorial: false, amount: 1 },
      { set: 3, stat: 2, grade: 5, ancient: false, immemorial: false, amount: 2 },
      { set: 15, stat: 2, grade: 5, ancient: false, immemorial: false, amount: 3 },
    ],
    grindstones: [
      { set: 3, stat: 2, grade: 4, ancient: false, immemorial: false, amount: 1 },
      { set: 3, stat: 2, grade: 5, ancient: false, immemorial: false, amount: 2 },
    ],
  };
  assert.equal(gemValueFromStock(rune, 2, stock), 13, "取同套裝稀有/傳說中較高的傳說");
  assert.equal(gemValueFromStock(rune, 12, stock), 0, "沒有命中寶石");
  assert.equal(grindValueFromStock(rune, 2, stock), 10, "傳說磨石 +10");
  assert.equal(grindValueFromStock(rune, 11, stock), 0, "抵抗不能精煉");
});

check("持有素材分數：低等級素材分數低於傳說 MAX，分數與達標都據此判斷", () => {
  const rune = mkEnchantRune(8308, [[8, 15], [2, 20], [6, 20], [9, 10]]);
  const t = analyzeEnchantScore([rune])[0];
  assert.ok(t.best);
  const stat = t.best.toT;
  const fullStock = {
    gems: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map((s) => ({ set: 3, stat: s, grade: 5, ancient: false, immemorial: false, amount: 1 })),
    grindstones: [1, 2, 3, 4, 5, 6, 8].map((s) => ({ set: 3, stat: s, grade: 5, ancient: false, immemorial: false, amount: 1 })),
  };
  const rareStock = {
    gems: [{ set: 3, stat, grade: 3, ancient: false, immemorial: false, amount: 1 }],
    grindstones: [{ set: 3, stat, grade: 3, ancient: false, immemorial: false, amount: 1 }],
  };
  assert.equal(maxScoreWithEnchantStock(t, fullStock), t.maxScore, "全傳說素材等於理論 MAX");
  const rareScore = maxScoreWithEnchantStock(t, rareStock);
  assert.ok(rareScore < t.maxScore, "稀有素材分數低於傳說 MAX");
  const kept = filterEnchantScoreByStock(t, rareStock);
  assert.ok(kept);
  assert.equal(kept.maxScore, rareScore, "卡片顯示持有素材精滿後的分數");
  assert.equal(kept.best.toGem, gemStoneMax(stat, 3, false), "寶石數值改用持有等級");
  assert.equal(kept.best.toGrind, grindStoneMax(stat, 3, false), "磨石數值改用持有等級");
  assert.equal(kept.best.scoreAfter, rareScore);
  // 普通素材只會把分數拉低，精魔反而吃虧，應直接排除
  const commonStock = {
    gems: [{ set: 3, stat, grade: 1, ancient: false, immemorial: false, amount: 1 }],
    grindstones: [{ set: 3, stat, grade: 1, ancient: false, immemorial: false, amount: 1 }],
  };
  assert.equal(filterEnchantScoreByStock(t, commonStock), null, "素材太差、精魔後反而更低分就不列");
});

check("主屬篩選選項涵蓋所有可能的主屬性", () => {
  assert.deepEqual(ENCHANT_MAIN_STATS, [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12]);
});

/** 賽季記錄 / 對局摘要的測試資料（三方公會，我方第 3 名 +13 獎牌） */
function siegeSummaryFixture(extra = {}) {
  return normalizeMatchSummary({
    match_id: 2025120523000001,
    siege_id: 2025120523,
    season: 23,
    match_start_time: 1796300000,
    match_finish_time: 1796400000,
    my_guild_id: 87876,
    my_guild_name: "-惡魔卡普拉-",
    guilds: [
      { id: 87876, name: "-惡魔卡普拉-", score: 13390.56, pos: 3, rating: 4003, guildsiege_score_var: 13 },
      { id: 111, name: "DAWN", score: 16071.93, pos: 1, rating: 4003 },
      { id: 222, name: "Nôn Lá Squad", score: 14000, pos: 2, rating: 4003 },
    ],
    ...extra,
  });
}

/** 一場我方進攻的戰報（battleKey = siege_id:match_id:log_id:base） */
function siegeBattleFixture(extra = {}) {
  return {
    uid: "battle-1",
    battleType: "Siege",
    wizardId: 1001,
    wizardName: "Me",
    guildId: 87876,
    guildName: "-惡魔卡普拉-",
    oppGuildId: 111,
    oppGuildName: "DAWN",
    oppWizardId: 2002,
    oppWizardName: "Enemy",
    battleKey: "2025120523:2025120523000001:202512052300000001:1",
    time: 1796350000,
    win: true,
    rank: 4003,
    defense: [101, 102, 103],
    counter: [201, 202, 203],
    ...extra,
  };
}

check("siege: 只有賽季記錄（0 戰報）也能建立對局、名次與獎牌", () => {
  const summary = siegeSummaryFixture();
  assert.ok(summary, "外掛的 snake_case 對局摘要要能正規化");
  assert.equal(summary.matchId, 2025120523000001);
  assert.equal(summary.siegeId, 2025120523);
  assert.equal(summary.season, 23);
  assert.equal(summary.start, 1796300000);
  assert.equal(summary.end, 1796400000);
  assert.equal(summary.myGuildId, 87876);
  assert.equal(summary.guilds.length, 3);
  assert.equal(summary.guilds[0].increment, 13, "guildsiege_score_var 要保留成賽季獎牌");

  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [summary]);
  assert.equal(matches.length, 1);
  const match = matches[0];
  assert.equal(match.key, "m:2025120523000001");
  assert.equal(match.battles.length, 0);
  assert.equal(match.hasSummary, true);
  assert.deepEqual(match.guilds.map((guild) => guild.name), ["DAWN", "Nôn Lá Squad", "-惡魔卡普拉-"]);
  assert.equal(match.ourRank, 3);
  assert.equal(match.increment, 13);
  assert.deepEqual(match.opponents.map((opponent) => opponent.name), ["DAWN", "Nôn Lá Squad"]);
  assert.equal(match.season, 23);
  assert.equal(siegeMatchKey(summary), "m:2025120523000001");
});

check("siege: 戰報與賽季記錄用同一個 match_id 合併成一場對局", () => {
  const battle = siegeBattleFixture();
  const matches = buildSiegeMatches([battle], "-惡魔卡普拉-", [siegeSummaryFixture()]);
  assert.equal(matches.length, 1);
  const match = matches[0];
  assert.equal(match.battles.length, 1, "戰報要補進同一場對局");
  assert.equal(match.offense, 1);
  assert.equal(match.defense, 0);
  assert.equal(match.wins, 1);
  assert.equal(match.losses, 0);
  assert.equal(match.hasSummary, true);
  assert.equal(match.ourRank, 3);
  assert.equal(match.increment, 13);
  assert.deepEqual(match.opponents.map((opponent) => opponent.name), ["DAWN", "Nôn Lá Squad"]);
});

check("siege: 沒有存檔公會名稱時用上傳者的公會 id 判斷名次", () => {
  const matches = buildSiegeMatches([], "", [siegeSummaryFixture()]);
  assert.equal(matches[0].ourRank, 3);
  assert.equal(matches[0].increment, 13);
});

/** 真實封包（2026-12-14）：對局內 match_score_increment 是 11，但賽季獎牌是 +8。 */
function siegeRealFixture(extra = {}) {
  return normalizeMatchSummary({
    match_id: 2026120301000001,
    siege_id: 2026120301,
    season: 23,
    my_guild_id: 87876,
    my_guild_name: "-惡魔卡普拉-",
    guilds: [
      { id: 237459, name: "Ørphanage", score: 20000, pos: 1, rating: 4003, match_score_increment: 31 },
      { id: 87876, name: "-惡魔卡普拉-", score: 17615, pos: 2, rating: 4003, match_score_increment: 11 },
      { id: 229846, name: "[▸Exotic◂]", score: 12373, pos: 3, rating: 4003, match_score_increment: 1 },
    ],
    ...extra,
  });
}

check("siege: match_score_increment 是對局內分數增量，不能當成賽季獎牌", () => {
  const summary = siegeRealFixture();
  const mine = summary.guilds.find((guild) => guild.id === 87876);
  assert.equal(mine.increment, undefined, "match_score_increment 不該被讀成獎牌");
  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [summary]);
  assert.equal(matches[0].ourRank, 2);
  assert.equal(matches[0].increment, null, "沒有 guildsiege_score_var 時獎牌留空，不顯示錯誤數字");
});

check("siege: 舊資料沒有 medal 標記的 increment 不再當成獎牌", () => {
  const summary = normalizeMatchSummary({
    match_id: 2026120202000004,
    siege_id: 2026120202,
    guilds: [
      { id: 87876, name: "-惡魔卡普拉-", score: 20000, increment: 24 },
      { id: 230392, name: "DAWN", score: 18529 },
      { id: 217440, name: "Nôn Lá Squad", score: 16131 },
    ],
  });
  assert.equal(summary.guilds[0].increment, undefined, "沒有 medal 標記就是舊的 match_score_increment");
});

check("siege: 賽季獎牌以 guildsiege_score_var 為準（+8 而不是 +11）", () => {
  const summary = siegeRealFixture();
  const mine = summary.guilds.find((guild) => guild.id === 87876);
  mine.increment = 8; // 外掛從 GetGuildSiegeMatchLog 的 guildsiege_score_var 補上
  mine.medal = 8;
  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [summary]);
  assert.equal(matches[0].ourRank, 2);
  assert.equal(matches[0].increment, 8);
  assert.equal(
    matches[0].guilds.find((guild) => guild.id === 87876).increment,
    8,
    "獎牌要掛在我方公會上",
  );
});

check("siege: 後來沒有獎牌的摘要不能把已有的賽季獎牌蓋掉", () => {
  const withMedal = siegeRealFixture();
  const mine = withMedal.guilds.find((guild) => guild.id === 87876);
  mine.increment = 8;
  mine.medal = 8;
  const withoutMedal = siegeRealFixture();
  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [withMedal, withoutMedal]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].increment, 8, "覆蓋 guilds 時要保留舊的獎牌");
});

check("siege: 合併同一場的重複來源時，獎牌要從有獎牌的那邊補過來", () => {
  const at = (value) => Math.floor(Date.parse(`${value}+08:00`) / 1000);
  const guilds = [
    { id: 87876, name: "-惡魔卡普拉-", score: 17615, pos: 2, rating: 4003 },
    { id: 237459, name: "Ørphanage", score: 20000, pos: 1, rating: 4003 },
    { id: 229846, name: "[▸Exotic◂]", score: 12373, pos: 3, rating: 4003 },
  ];
  // 先來的來源沒有 match_id、也沒有獎牌
  const withoutId = normalizeMatchSummary({
    siege_id: 2026120301,
    start: at("2026-12-14T12:00:00"),
    end: at("2026-12-15T11:00:00"),
    my_guild_id: 87876,
    guilds,
  });
  // 後來的來源有 match_id 與賽季獎牌
  const withMedal = normalizeMatchSummary({
    match_id: 2026120301000001,
    siege_id: 2026120301,
    start: at("2026-12-14T12:00:00"),
    end: at("2026-12-15T11:00:00"),
    my_guild_id: 87876,
    guilds: guilds.map((guild) => (guild.id === 87876 ? { ...guild, medal: 8 } : { ...guild })),
  });
  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [withoutId, withMedal]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].increment, 8);
});

check("siege: 對局列表依結束時間排序，公會名稱比對忽略零寬字元", () => {
  const older = siegeSummaryFixture({ match_id: 2025113023000001, match_finish_time: 1796000000 });
  const newer = siegeSummaryFixture({ match_id: 2025120723000001, match_finish_time: 1797000000 });
  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [older, newer].filter(Boolean));
  assert.deepEqual(matches.map((match) => match.matchId), [2025120723000001, 2025113023000001]);
  assert.equal(siegeGuildKey("  -惡魔\u200b卡普拉- "), "-惡魔卡普拉-");
});

check("siege: 同一場對局的重複來源（其中一邊沒有 match_id）會合併成一場", () => {
  const at = (value) => Math.floor(Date.parse(`${value}+08:00`) / 1000);
  const guildRows = [
    { id: 87876, name: "-惡魔卡普拉-", score: 12000, pos: 2, rating: 4003, medal: 12 },
    { id: 3001, name: "- Exotic -", score: 15000, pos: 1, rating: 4003 },
    { id: 3002, name: "Ørphanage", score: 9000, pos: 3, rating: 4003 },
  ];
  const start = at("2026-12-14T12:00:00");
  const finish = at("2026-12-15T11:00:00");
  const withId = normalizeMatchSummary({
    match_id: 2026121402000001,
    siege_id: 2026121402,
    season: 23,
    start,
    end: finish,
    my_guild_id: 87876,
    guilds: guildRows,
  });
  // 「賽季記錄」的完成對局：時間相同、公會相同，但沒有 match_id
  const withoutId = normalizeMatchSummary({
    siege_id: 2026121402,
    start,
    end: at("2026-12-15T03:29:00"),
    my_guild_id: 87876,
    guilds: guildRows,
  });
  assert.equal(withoutId.matchId, 0);
  const battles = [
    {
      ...siegeBattleFixture(),
      uid: "dup-1",
      battleKey: "2026121402:2026121402000001:202612140200000001:1",
      time: at("2026-12-14T14:32:00"),
      win: true,
      oppGuildId: 3001,
      oppGuildName: "- Exotic -",
    },
    {
      ...siegeBattleFixture(),
      uid: "dup-2",
      battleKey: "2026121402:2026121402000001:202612140200000002:1",
      time: at("2026-12-15T01:10:00"),
      win: true,
      oppGuildId: 3002,
      oppGuildName: "Ørphanage",
    },
  ];

  const matches = buildSiegeMatches(battles, "-惡魔卡普拉-", [withId, withoutId]);
  assert.equal(matches.length, 1, "同一場對局只留一筆");
  const match = matches[0];
  assert.equal(match.battles.length, 2);
  assert.equal(match.offense, 2);
  assert.equal(match.defense, 0);
  assert.equal(match.wins, 2);
  assert.equal(match.ourRank, 2);
  assert.equal(match.increment, 12);
  assert.equal(match.hasSummary, true);
  assert.equal(match.end, finish, "保留較晚的結束時間（賽程結束時間）");
  assert.deepEqual(match.opponents.map((item) => item.name), ["- Exotic -", "Ørphanage"]);
});

check("siege: 同樣三方公會但時間不重疊（隔一週再遇）不合併", () => {
  const at = (value) => Math.floor(Date.parse(`${value}+08:00`) / 1000);
  const guildRows = [
    { id: 87876, name: "-惡魔卡普拉-", score: 12000, pos: 2, rating: 4003, medal: 12 },
    { id: 3001, name: "- Exotic -", score: 15000, pos: 1, rating: 4003 },
    { id: 3002, name: "Ørphanage", score: 9000, pos: 3, rating: 4003 },
  ];
  const first = normalizeMatchSummary({
    match_id: 2026120702000001,
    siege_id: 2026120702,
    guilds: guildRows,
    start: at("2026-12-07T12:00:00"),
    end: at("2026-12-08T11:00:00"),
  });
  const second = normalizeMatchSummary({
    match_id: 2026121402000001,
    siege_id: 2026121402,
    guilds: guildRows,
    start: at("2026-12-14T12:00:00"),
    end: at("2026-12-15T11:00:00"),
  });
  const matches = buildSiegeMatches([], "-惡魔卡普拉-", [first, second]);
  assert.equal(matches.length, 2);
  assert.deepEqual(matches.map((match) => match.matchId), [2026121402000001, 2026120702000001]);
});

check("siege: 公會 rating_id 牌位標籤（4003 = G3）", () => {
  assert.equal(siegeRankLabel(4003), "G3", "4003 是 G3（不是 G1）");
  assert.equal(siegeRankLabel(4002), "G2");
  assert.equal(siegeRankLabel(4001), "G1");
  assert.equal(siegeRankLabel(3003), "C3");
  assert.equal(siegeRankLabel(3002), "C2");
  assert.equal(siegeRankLabel(3001), "C1");
  assert.equal(siegeRankLabel(0), "—");
  assert.equal(siegeRankLabel(1234), "#1234", "未知 rating_id 直接顯示編號，不要猜錯牌位");
});

check("siege: 進行中的對局不顯示名次 / 獎牌", () => {
  const at = (value) => Math.floor(Date.parse(`${value}+08:00`) / 1000);
  const finish = at("2026-12-15T11:00:00");
  const match = { start: at("2026-12-14T12:00:00"), end: finish };
  assert.equal(siegeMatchLive(match, at("2026-12-15T03:00:00")), true, "結束時間還沒到 = 進行中");
  assert.equal(siegeMatchLive(match, finish), false, "結束時間到了 = 已結束");
  assert.equal(siegeMatchLive(match, finish + 1), false);
  assert.equal(siegeMatchLive({ end: 0 }, finish), false, "沒有結束時間時不判定為進行中");
});

check("siege: mergeSiegeBattles 重複戰報只留一筆（對局摘要不影響去重）", () => {
  const battle = siegeBattleFixture();
  const merged = mergeSiegeBattles([battle], [{ ...battle, time: battle.time - 10, win: false }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].win, true, "重複上傳時保留原本的紀錄");
});

check("siege: 防守戰報只有防守隊（進攻隊未知）也能建立紀錄", () => {
  const defenseOnly = normalizeSiegeBattle({
    battleType: "SiegeObserver",
    wizard_id: 2002,
    wizard_name: "Enemy",
    guild_id: 111,
    guild_name: "DAWN",
    opp_wizard_id: 1001,
    opp_wizard_name: "Me",
    opp_guild_id: 87876,
    opp_guild_name: "-惡魔卡普拉-",
    battle_key: "2025120523:2025120523000001:202512052300000009:1",
    battleDateTime: 1796350000,
    win_lose: 2,
    defense: { units: [101, 102, 103] },
    counter: { units: [] },
  });
  assert.ok(defenseOnly, "SiegeObserver 允許只有防守隊");
  assert.deepEqual(defenseOnly.defense, [101, 102, 103]);
  assert.deepEqual(defenseOnly.counter, []);
  assert.equal(defenseOnly.win, false, "win_lose 2 = 防守方勝利");

  const attackWithoutCounter = normalizeSiegeBattle({
    battleType: "Siege",
    wizard_id: 1001,
    battle_key: "k",
    battleDateTime: 1796350000,
    defense: { units: [101, 102, 103] },
    counter: { units: [] },
  });
  assert.equal(attackWithoutCounter, null, "一般進攻紀錄仍需要進攻隊");
});

check("siege: 防守戰報的勝負要從我方角度計算", () => {
  const defenseBattle = {
    ...siegeBattleFixture(),
    uid: "defense-1",
    battleType: "SiegeObserver",
    wizardId: 2002,
    wizardName: "Enemy",
    guildId: 111,
    guildName: "DAWN",
    oppWizardId: 1001,
    oppWizardName: "Me",
    oppGuildId: 87876,
    oppGuildName: "-惡魔卡普拉-",
    counter: [],
    win: true, // win_lose 1 = 對手進攻成功 → 我方防守失敗
    battleKey: "2025120523:2025120523000001:202512052300000009:1",
  };
  const matches = buildSiegeMatches([defenseBattle], "-惡魔卡普拉-", [siegeSummaryFixture()]);
  assert.equal(matches.length, 1);
  const match = matches[0];
  assert.equal(match.defense, 1);
  assert.equal(match.offense, 0);
  assert.equal(match.wins, 0, "對手進攻成功 = 我方防守失敗");
  assert.equal(match.losses, 1);
  assert.equal(siegeWinOf(defenseBattle, "-惡魔卡普拉-"), false);
  assert.equal(siegeWinOf({ ...defenseBattle, win: false }, "-惡魔卡普拉-"), true);
  assert.equal(siegeWinOf(siegeBattleFixture(), "-惡魔卡普拉-"), true, "進攻紀錄維持原判定");
});

check("siege: 對局紀錄可依成員 / 敵方成員 / 魔靈篩選", () => {
  const mine = "-惡魔卡普拉-";
  const attack = siegeBattleFixture(); // 我方 Me 打 Enemy（counter 201/202/203）
  const attack2 = siegeBattleFixture({
    uid: "battle-2",
    wizardId: 1002,
    wizardName: "Mate",
    oppWizardId: 2003,
    oppWizardName: "Enemy2",
    counter: [201, 205, 206],
    defense: [103, 104, 105],
    win: false,
  });
  // 防守紀錄：wizard 是對手 Enemy、oppWizard 才是我方 Me
  const defense = siegeBattleFixture({
    uid: "battle-3",
    battleType: "SiegeObserver",
    wizardId: 2002,
    wizardName: "Enemy",
    guildId: 111,
    guildName: "DAWN",
    oppWizardId: 1001,
    oppWizardName: "Me",
    oppGuildId: 87876,
    oppGuildName: mine,
    counter: [],
    defense: [101, 102, 107],
    win: false,
  });
  const battles = [attack, attack2, defense];

  const members = siegeMemberOptions(battles, mine, true);
  assert.deepEqual(
    members.map((option) => option.label).sort(),
    ["Mate", "Me"],
    "我方成員選項：防守紀錄要用 oppWizard（我方守方）",
  );
  const opponents = siegeMemberOptions(battles, mine, false);
  assert.deepEqual(
    opponents.map((option) => option.label).sort(),
    ["Enemy", "Enemy2"],
    "敵方成員選項：防守紀錄要用 wizard（對手進攻方）",
  );
  assert.deepEqual(siegeMonsterIds(battles), [101, 102, 103, 104, 105, 107, 201, 202, 203, 205, 206]);

  const meKey = siegeMemberOf(attack, "offense", true).key;
  assert.equal(meKey, "id:1001");
  assert.equal(siegeMemberOf(defense, "defense", true).key, "id:1001", "防守紀錄的我方成員是 oppWizard");
  assert.equal(siegeMemberOf(defense, "defense", false).key, "id:2002", "防守紀錄的敵方成員是 wizard");

  const all = siegeFilterBattles(battles, mine, {});
  assert.equal(all.length, 3, "沒有條件時原樣回傳");

  const offenseOnly = siegeFilterBattles(battles, mine, { side: "offense" });
  assert.deepEqual(offenseOnly.map((battle) => battle.uid), ["battle-1", "battle-2"]);

  const byMember = siegeFilterBattles(battles, mine, { member: "id:1001" });
  assert.deepEqual(byMember.map((battle) => battle.uid), ["battle-1", "battle-3"], "Me 的進攻與防守紀錄都要出現");

  const byOppMember = siegeFilterBattles(battles, mine, { oppMember: "id:2002" });
  assert.deepEqual(byOppMember.map((battle) => battle.uid), ["battle-1", "battle-3"], "同一敵人的進攻與防守紀錄");

  const byMonster = siegeFilterBattles(battles, mine, { monsterId: 205 });
  assert.deepEqual(byMonster.map((battle) => battle.uid), ["battle-2"]);

  const defenseMonster = siegeFilterBattles(battles, mine, { monsterId: 101 });
  assert.deepEqual(defenseMonster.map((battle) => battle.uid), ["battle-1", "battle-3"], "進攻隊與防守隊的魔靈都算");

  const combined = siegeFilterBattles(battles, mine, {
    side: "offense",
    member: "id:1002",
    monsterId: 201,
  });
  assert.deepEqual(combined.map((battle) => battle.uid), ["battle-2"], "條件之間是 AND");

  const none = siegeFilterBattles(battles, mine, { side: "defense", member: "id:1002" });
  assert.equal(none.length, 0, "防守分頁不會出現 Mate 的紀錄");

  assert.equal(siegeFilterBattles(battles, mine, { member: "all", oppMember: "all", monsterId: 0 }).length, 3);
});

function core30Rune(id, slot, set, main, subs = []) {
  return {
    id,
    set,
    slot,
    grade: 6,
    level: 15,
    main: { t: main[0], v: main[1] },
    prefix: { t: 0, v: 0 },
    subs: subs.map(([t, v, g = 0]) => ({ t, v, g, gem: 0 })),
    occupied: 0,
    ancient: false,
    locked: false,
    eff: 0,
    effMax: 0,
  };
}

function core30UnitFixture() {
  const mk = (id, name, spd) => ({
    id,
    name,
    el: 1,
    nat: 5,
    awk: 1,
    icon: "",
    hp: 10000,
    atk: 1000,
    def: 1000,
    spd,
    cr: 15,
    cd: 50,
    res: 15,
    acc: 0,
  });
  // 4 件暴走（位置 1/3/4/6）＋2 件意志（位置 2/5）；主屬性：2 速、4 體%、6 體%
  const mains = { 1: [3, 160], 2: [8, 42], 3: [5, 160], 4: [2, 63], 5: [1, 2448], 6: [2, 63] };
  const sets = { 1: 13, 2: 15, 3: 13, 4: 13, 5: 15, 6: 13 };
  const fastRunes = [];
  const slowRunes = [];
  let nextId = 1;
  for (const slot of [1, 2, 3, 4, 5, 6]) {
    const speedSub = slot === 2 ? [] : slot === 1 && fastRunes.length === 0 ? [[8, 10], [2, 10], [4, 10]] : [[8, 10]];
    fastRunes.push(core30Rune(nextId++, slot, sets[slot], mains[slot], speedSub));
    if (slot === 1) slowRunes.push(core30Rune(nextId++, slot, sets[slot], mains[slot], [[8, 5], [2, 10]]));
    else if (slot === 2) slowRunes.push(core30Rune(nextId++, slot, sets[slot], mains[slot], []));
    else slowRunes.push(core30Rune(nextId++, slot, sets[slot], mains[slot], [[8, 5]]));
  }
  const upgrade = core30Rune(nextId++, 1, 13, mains[1], [[8, 10], [2, 10], [4, 5]]);
  return {
    runes: [...fastRunes, ...slowRunes, upgrade],
    upgradeId: upgrade.id,
    units: [
      { id: 5001, master: 1, stars: 6, level: 40, runes: fastRunes.map((r) => r.id), artifacts: [], locked: false },
      { id: 5002, master: 2, stars: 6, level: 40, runes: slowRunes.map((r) => r.id), artifacts: [], locked: false },
    ],
    monsters: new Map([
      [1, mk(1, "Fast", 100)],
      [2, mk(2, "Slow", 100)],
    ]),
  };
}

check("rtaCore30: 只認暴走/絕望 4 件 + 意志 2 件", () => {
  const r = (set) => core30Rune(1, 1, set, [3, 160]);
  assert.equal(core30FourSetOf([r(13), r(13), r(13), r(13), r(15), r(15)]), 13);
  assert.equal(core30FourSetOf([r(10), r(10), r(10), r(10), r(15), r(15)]), 10);
  assert.equal(core30FourSetOf([r(13), r(13), r(13), r(13), r(14), r(15)]), null, "副套裝不是意志");
  assert.equal(core30FourSetOf([r(13), r(13), r(13), r(15), r(15), r(15)]), null, "不是 4+2");
  assert.equal(core30FourSetOf([r(13), r(13), r(13), r(13), r(15)]), null, "不足 6 顆");
});

check("rtaCore30: 從 RTA 最愛與配裝挑出核心候選", () => {
  const fx = core30UnitFixture();
  const invalid = [
    core30Rune(201, 1, 13, [3, 160]),
    core30Rune(202, 2, 13, [8, 42]),
    core30Rune(203, 3, 13, [5, 160]),
    core30Rune(204, 4, 13, [2, 63]),
    core30Rune(205, 5, 14, [1, 2448]),
    core30Rune(206, 6, 14, [2, 63]),
  ];
  const account = {
    runes: [...fx.runes, ...invalid],
    artifacts: [],
    units: [
      ...fx.units,
      { id: 5003, master: 3, stars: 6, level: 40, runes: invalid.map((r) => r.id), artifacts: [], locked: false },
      { id: 5004, master: 4, stars: 6, level: 40, runes: fx.units[0].runes, artifacts: [], locked: false },
    ],
    rta: {
      favorites: [5001, 5003],
      loadouts: {
        5001: { runes: fx.units[0].runes, artifacts: [] },
        5003: { runes: invalid.map((r) => r.id), artifacts: [] },
      },
      runeSync: 0,
    },
  };
  const candidates = findRtaCore30Candidates(account, new Map([...fx.monsters, [3, { ...fx.monsters.get(1), id: 3, name: "Other" }], [4, { ...fx.monsters.get(1), id: 4, name: "NotFav" }]]));
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].unitId, 5001);
  assert.equal(candidates[0].fourSet, 13);
  assert.equal(candidates[0].monster.name, "Fast");
  assert.deepEqual(candidates[0].runes.map((r) => r.slot), [1, 2, 3, 4, 5, 6], "符文要依位置排好");
});

check("rtaCore30: 兩隻同時配符，維持速度順序並升級可用符文", () => {
  const fx = core30UnitFixture();
  const account = {
    runes: fx.runes,
    artifacts: [],
    units: fx.units,
    rta: {
      favorites: [5001, 5002],
      loadouts: {
        5001: { runes: fx.units[0].runes, artifacts: [] },
        5002: { runes: fx.units[1].runes, artifacts: [] },
      },
      runeSync: 0,
    },
  };
  const result = optimizeRtaCore30(account, fx.monsters, { tolerance: 0.03 });
  assert.equal(result.selectedCount, 2);
  assert.equal(result.candidateCount, 2);
  assert.equal(result.units.length, 2);
  assert.equal(result.units[0].name, "Fast", "速度較快的排前面");
  assert.equal(result.units[1].name, "Slow");
  assert.equal(result.units[0].before.spd, 192);
  assert.equal(result.units[1].before.spd, 167);
  assert.ok(result.units[1].stats.spd > result.units[1].before.spd, "Slow 應換上更快的符文");
  assert.ok(result.units[1].changedSlots.includes(1), "Slow 換了 1 號符文");
  assert.equal(result.units[1].runeIds[0], fx.upgradeId, "Slow 1 號換成升級符文");
  assert.ok(result.units[0].stats.spd >= result.units[1].stats.spd, "速度順序維持");
  assert.ok(result.units[0].stats.spd >= result.units[0].before.spd, "速度不可低於目前");
  const used = result.units.flatMap((u) => u.runeIds);
  assert.equal(new Set(used).size, 12, "12 顆符文不可重複");
  assert.equal(result.units.filter((u) => u.changedSlots.length > 0).length, result.unitsChanged);
  assert.ok(result.qualityGain > 0, "加權分數應提升");

  // 指定魔靈
  const only = optimizeRtaCore30(account, fx.monsters, { units: ["slow"] });
  assert.equal(only.selectedCount, 1);
  assert.equal(only.units[0].name, "Slow");
  // 不存在的魔靈 → 警告
  const missing = optimizeRtaCore30(account, fx.monsters, { units: ["Slow", "NoSuch"] });
  assert.equal(missing.selectedCount, 1);
  assert.ok(missing.warnings.some((w) => w.includes("NoSuch")));
});

check("rtaWish: 預設條件、清理與套裝摘要", () => {
  const empty = createEmptyRtaWish();
  assert.equal(empty.enabled, true);
  assert.equal(empty.mode, "4+2");
  assert.equal(rtaWishHasRequirements(empty), false);
  assert.equal(rtaWishIsActive(empty), false);

  const cleaned = cleanRtaUnitWish({
    enabled: false,
    mode: "weird",
    set4: 99,
    set2: 25,
    set2b: 15,
    mains: { 2: [8, 8, 2], 4: [0], 6: [9, -1] },
    subWeights: { spd: 9, cr: -2, hp: 2 },
    min: { spd: -5, hp: 30000, atk: "x" },
  });
  assert.equal(cleaned.enabled, false);
  assert.equal(cleaned.mode, "4+2");
  assert.equal(cleaned.set4, 0, "無效的 4 件套要清成不限");
  assert.equal(cleaned.set2, 0, "無形不是可選 2 件套");
  assert.equal(cleaned.set2b, 15);
  assert.deepEqual(cleaned.mains[2], [8, 2], "主屬性最多 2 個並去重");
  assert.deepEqual(cleaned.mains[4], []);
  assert.deepEqual(cleaned.mains[6], [9]);
  assert.deepEqual(cleaned.subWeights, { spd: 3, hp: 2 }, "副屬性權重限制在 0–3");
  assert.deepEqual(cleaned.min, { hp: 30000 });
  assert.equal(cleanRtaUnitWish(null), null);

  const w = { ...empty, set4: 13, set2: 15, enabled: true };
  assert.equal(rtaWishHasRequirements(w), true);
  assert.equal(rtaWishIsActive(w), true);
  assert.equal(rtaWishIsActive({ ...w, enabled: false }), false);
  assert.equal(rtaWishSetSummary(w), "暴走×4＋意志×2");
  assert.equal(rtaWishSetSummary({ ...empty, mode: "2+2+2", set2: 15, set2b: 15, set2c: 15 }), "意志×6");
});

function wishMonster(id, name, spd = 100) {
  return { id, name, el: 1, nat: 5, awk: 1, icon: "", hp: 10000, atk: 1000, def: 1000, spd, cr: 15, cd: 50, res: 15, acc: 0 };
}

function wishRuneSet(startId, set, subsBySlot = {}) {
  const mains = { 1: [3, 160], 2: [8, 42], 3: [5, 160], 4: [9, 58], 5: [1, 2448], 6: [2, 63] };
  const out = [];
  let id = startId;
  for (const slot of [1, 2, 3, 4, 5, 6]) {
    out.push(core30Rune(id++, slot, set, mains[slot], subsBySlot[slot] ?? []));
  }
  return out;
}

check("rtaWish: 同時配符可達成條件、必備副屬性與三意志", () => {
  const monster = wishMonster(1, "WishA");
  const runes = [
    ...wishRuneSet(1, 13, { 1: [[8, 5]] }), // 暴走×6（位置 1 帶速度副屬性）
    ...wishRuneSet(101, 15, { 1: [[8, 5]] }), // 意志×6
  ];
  const account = {
    runes,
    artifacts: [],
    units: [{ id: 9001, master: 1, stars: 6, level: 40, runes: [], artifacts: [], locked: false }],
    rta: { loadouts: {}, favorites: [9001] },
  };
  const monsters = new Map([[1, monster]]);
  const wish = {
    ...createEmptyRtaWish(),
    set4: 13,
    set2: 15,
    mains: { 2: [8], 4: [9], 6: [2] },
    subWeights: { spd: 3, hp: 2 },
    min: { spd: 147, hp: 15000 },
  };
  const result = planRtaWishes(account, monsters, [9001], { 9001: wish });
  assert.equal(result.configuredCount, 1);
  assert.equal(result.allOk, true);
  assert.equal(result.units[0].status, "ok");
  assert.equal(result.units[0].standaloneOk, true);
  assert.equal(result.units[0].runeIds.length, 6);
  assert.ok(result.units[0].stats.spd >= 147, "速度下限要達成");
  assert.ok(result.units[0].stats.hp >= 15000, "體力下限要達成");
  const chosen = result.units[0].runeIds.map((id) => runes.find((r) => r.id === id));
  assert.ok(chosen.every((r) => r && r.slot >= 1), "六個位置的符文都存在");
  const sets = chosen.map((r) => r.set).sort((a, b) => a - b).join(",");
  assert.equal(sets, "13,13,13,13,15,15", "4 件暴走 + 2 件意志");
  assert.ok(chosen.some((r) => (r.subs ?? []).some((s) => s.t === 8)) || chosen.some((r) => r.prefix?.t === 8), "必備副屬性：至少一顆有速度副屬性");
  const used = new Set(result.units[0].runeIds);
  assert.equal(used.size, 6, "符文不可重複");

  // 三意志（2+2+2 三組都選意志）
  const triple = planRtaWishes(account, monsters, [9001], {
    9001: { ...createEmptyRtaWish(), mode: "2+2+2", set2: 15, set2b: 15, set2c: 15, min: { spd: 142 } },
  });
  assert.equal(triple.allOk, true);
  const tripleSets = triple.units[0].runeIds.map((id) => runes.find((r) => r.id === id).set);
  assert.ok(tripleSets.every((set) => set === 15), "三意志要選到 6 顆意志符文");
});

check("rtaWish: 做不到時回報缺少的面板下限與必備副屬性", () => {
  const monster = wishMonster(2, "WishB");
  const runes = [...wishRuneSet(201, 13), ...wishRuneSet(221, 15)];
  const account = {
    runes,
    artifacts: [],
    units: [{ id: 9002, master: 2, stars: 6, level: 40, runes: [], artifacts: [], locked: false }],
    rta: { loadouts: {}, favorites: [9002] },
  };
  const monsters = new Map([[2, monster]]);

  const tooFast = planRtaWishes(account, monsters, [9002], {
    9002: { ...createEmptyRtaWish(), set4: 13, set2: 15, min: { spd: 500 } },
  });
  assert.equal(tooFast.units[0].status, "impossible");
  assert.equal(tooFast.units[0].standaloneOk, false);
  const minMiss = tooFast.units[0].misses.find((m) => m.type === "min" && m.key === "spd");
  assert.ok(minMiss, "要回報速度下限不足");
  assert.equal(minMiss.required, 500);
  assert.ok(minMiss.actual < 500);

  const missingSub = planRtaWishes(account, monsters, [9002], {
    9002: { ...createEmptyRtaWish(), set4: 13, set2: 15, subWeights: { cr: 3 } },
  });
  assert.equal(missingSub.units[0].status, "impossible", "沒有暴率副屬性時，必備副屬性要判定做不到");
  assert.ok(missingSub.units[0].misses.some((m) => m.type === "sub" && m.key === "cr"));
});

function wishSpeedRuneSet(startId, spdMain) {
  const mains = { 1: [3, 160], 2: [8, spdMain], 3: [5, 160], 4: [9, 58], 5: [1, 2448], 6: [2, 63] };
  const out = [];
  let id = startId;
  for (const slot of [1, 2, 3, 4, 5, 6]) out.push(core30Rune(id++, slot, 13, mains[slot]));
  return out;
}

check("rtaWish: 速度鏈設定清理與預設值", () => {
  const empty = createEmptyRtaWishSpeedChain();
  assert.deepEqual(empty, {
    enabled: false,
    gapMin: 0,
    gapMax: 2,
    anchorMode: "panel",
    anchorValue: 0,
    order: [],
    excluded: [],
    unitLimits: {},
  });
  assert.deepEqual(cleanRtaWishSpeedChain(null), empty);
  const cleaned = cleanRtaWishSpeedChain({
    enabled: true,
    gapMin: 9,
    gapMax: -3,
    anchorMode: "weird",
    anchorValue: -5,
    order: [3, "3", 0, "x", 5],
    excluded: [9, "9", 0, "x", -2, 11],
    unitLimits: {
      3: { min: 200, max: 0 },
      0: { min: 100, max: 200 },
      x: { min: 100, max: 200 },
      5: { min: 0, max: 0 },
      7: { min: -1, max: "300.4" },
      8: "bad",
    },
  });
  assert.equal(cleaned.enabled, true);
  assert.equal(cleaned.gapMin, 1, "gapMin 限制在 0–1");
  assert.equal(cleaned.gapMax, 2, "gapMax 無效時回到預設 2");
  assert.equal(cleaned.anchorMode, "panel");
  assert.equal(cleaned.anchorValue, 0);
  assert.deepEqual(cleaned.order, [3, 5], "順序去重、濾掉無效值");
  assert.deepEqual(cleaned.excluded, [9, 11], "不列入速度鏈的名單去重、濾掉無效值");
  assert.deepEqual(cleaned.unitLimits, { 3: { min: 200, max: 0 }, 7: { min: 0, max: 300 } }, "只留有效的個別速度限制");
  const bonus = cleanRtaWishSpeedChain({ anchorMode: "bonus", anchorValue: 170.4, gapMin: 1, gapMax: 1 });
  assert.equal(bonus.anchorMode, "bonus");
  assert.equal(bonus.anchorValue, 170);
  assert.equal(bonus.gapMin, 1);
  assert.equal(bonus.gapMax, 1);
  assert.equal(cleanRtaWishSpeedChain({ gapMin: 0, gapMax: 0 }).gapMax, 2);

  // Deck 狀態保存速度鏈，移除魔靈時順便從順序移除
  const deck = engine.createEmptyDeck();
  assert.deepEqual(deck.wishSpeedChain, empty, "新 Deck 預設不啟用速度鏈");
  const norm = engine.normalizeRtaDeckState({
    ...deck,
    pool: [11, 22, 33],
    wishSpeedChain: {
      enabled: true,
      gapMin: 1,
      gapMax: 2,
      anchorMode: "bonus",
      anchorValue: 170,
      order: [11, 22, 33],
      excluded: [22, 44],
      unitLimits: { 11: { min: 180, max: 0 }, 22: { min: 0, max: 220 }, 33: { min: 0, max: 0 } },
    },
  });
  assert.equal(norm.wishSpeedChain.enabled, true);
  assert.equal(norm.wishSpeedChain.anchorMode, "bonus");
  assert.equal(norm.wishSpeedChain.anchorValue, 170);
  assert.deepEqual(norm.wishSpeedChain.order, [11, 22, 33]);
  assert.deepEqual(norm.wishSpeedChain.excluded, [22, 44]);
  assert.deepEqual(norm.wishSpeedChain.unitLimits, { 11: { min: 180, max: 0 }, 22: { min: 0, max: 220 } });
  assert.equal(engine.normalizeRtaDeckState({ ...deck }).wishSpeedChain.enabled, false, "舊存檔沒有速度鏈時補預設值");
  const removed = engine.removePoolUnits(norm, [22]);
  assert.deepEqual(removed.wishSpeedChain.order, [11, 33]);
  assert.deepEqual(removed.wishSpeedChain.excluded, [44], "移除魔靈時也從不列入速度鏈名單清掉");
  assert.deepEqual(removed.wishSpeedChain.unitLimits, { 11: { min: 180, max: 0 } }, "移除魔靈時順便清掉牠的個別速度限制");
});

check("rtaWish: 速度鏈 0–2 可同速、1–2 不可同速並回報違規", () => {
  // 兩隻基礎速度 100、兩套完全相同的符文（面板 142）→ 戰鬥速度都 162（加成 +20）
  const monsters = new Map([
    [1, wishMonster(1, "ChainA", 100)],
    [2, wishMonster(2, "ChainB", 100)],
  ]);
  const runes = [...wishSpeedRuneSet(3001, 42), ...wishSpeedRuneSet(3011, 42)];
  const account = {
    runes,
    artifacts: [],
    units: [
      { id: 9201, master: 1, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
      { id: 9202, master: 2, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
    ],
    rta: { loadouts: {}, favorites: [9201, 9202] },
  };
  const wish = { ...createEmptyRtaWish(), min: { spd: 1 } };
  const wishes = { 9201: wish, 9202: wish };
  const chainBase = {
    order: [9201, 9202],
    gapMin: 0,
    gapMax: 2,
    lastPanelMin: 0,
    battleBonus: { 9201: 20, 9202: 20 },
  };

  const loose = planRtaWishes(account, monsters, [9201, 9202], wishes, { speedChain: chainBase });
  assert.ok(loose.speedChain, "要回傳速度鏈結果");
  assert.equal(loose.speedChain.ok, true, "0–2 允許同速");
  assert.equal(loose.speedChain.gapMin, 0);
  assert.equal(loose.speedChain.gapMax, 2);
  assert.equal(loose.allOk, true);
  assert.equal(loose.speedChain.rows.length, 2);
  for (const row of loose.speedChain.rows) {
    assert.equal(row.panelSpd, 142);
    assert.equal(row.bonus, 20, "回報傳入的戰鬥速度加成");
    assert.equal(row.battleSpd, 162, "戰鬥速度 = 面板速度 + 加成");
  }
  assert.equal(loose.speedChain.rows[0].gapToNext, 0);
  assert.equal(loose.speedChain.rows[0].gapOk, true);
  assert.equal(loose.speedChain.rows[1].gapToNext, null);
  assert.equal(loose.speedChain.misses.length, 0);

  const strict = planRtaWishes(account, monsters, [9201, 9202], wishes, {
    speedChain: { ...chainBase, gapMin: 1, gapMax: 2 },
  });
  assert.equal(strict.speedChain.ok, false, "1–2 不可同速");
  assert.equal(strict.speedChain.rows[0].gapToNext, 0);
  assert.equal(strict.speedChain.rows[0].gapOk, false);
  assert.ok(strict.speedChain.misses.some((m) => m.includes("戰鬥速度差 0")), "要回報相鄰同速違規");
  for (const unit of strict.units) {
    assert.equal(unit.status, "partial", "速度鏈違規要讓原本達成的魔靈變成部分達成");
    assert.ok(unit.misses.some((m) => m.type === "chain"), "違規原因要加進該魔靈的 misses");
  }
});

check("rtaWish: 速度鏈 1–2 嚴格遞減、計入隊長／建築加成與最後一隻下限", () => {
  // 三隻基礎速度 100；符文面板 142／131／120；加成 +10／+20／+30
  // → 唯一符合相鄰差距 1–2 的配法：戰鬥速度 152／151／150，最後一隻面板 120。
  const monsters = new Map([
    [1, wishMonster(1, "ChainA", 100)],
    [2, wishMonster(2, "ChainB", 100)],
    [3, wishMonster(3, "ChainC", 100)],
  ]);
  const runes = [
    ...wishSpeedRuneSet(3101, 42),
    ...wishSpeedRuneSet(3111, 31),
    ...wishSpeedRuneSet(3121, 20),
  ];
  const account = {
    runes,
    artifacts: [],
    units: [
      { id: 9301, master: 1, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
      { id: 9302, master: 2, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
      { id: 9303, master: 3, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
    ],
    rta: { loadouts: {}, favorites: [9301, 9302, 9303] },
  };
  const wish = { ...createEmptyRtaWish(), min: { spd: 1 } };
  const wishes = { 9301: wish, 9302: wish, 9303: wish };
  const chain = {
    order: [9301, 9302, 9303],
    gapMin: 1,
    gapMax: 2,
    lastPanelMin: 118,
    battleBonus: { 9301: 10, 9302: 20, 9303: 30 },
  };

  const ok = planRtaWishes(account, monsters, [9301, 9302, 9303], wishes, { speedChain: chain });
  assert.equal(ok.allOk, true);
  assert.equal(ok.speedChain.ok, true, "1–2 且最後一隻高於下限要達成");
  assert.equal(ok.speedChain.lastPanelMin, 118);
  assert.equal(ok.speedChain.lastBattleMin, 148, "最後戰鬥速度下限 = 面板下限 + 該隻加成");
  assert.deepEqual(
    ok.speedChain.rows.map((r) => [r.unitId, r.panelSpd, r.battleSpd, r.gapToNext, r.gapOk]),
    [
      [9301, 142, 152, 1, true],
      [9302, 131, 151, 1, true],
      [9303, 120, 150, null, true],
    ],
  );
  const used = new Set(ok.units.flatMap((u) => u.runeIds));
  assert.equal(used.size, 18, "18 顆符文不可重複");
  for (const row of ok.speedChain.rows) {
    const unit = ok.units.find((u) => u.unitId === row.unitId);
    assert.equal(row.panelSpd, unit.stats.spd, "速度鏈面板速度要和該隻最終面板一致");
    assert.equal(row.battleSpd, unit.stats.spd + row.bonus);
  }

  // 最後一隻下限拉高到 121（沒有符文可配到 121 以上的合法鏈）→ 回報最後一隻低於下限
  const tight = planRtaWishes(account, monsters, [9301, 9302, 9303], wishes, {
    speedChain: { ...chain, lastPanelMin: 121 },
  });
  assert.equal(tight.speedChain.ok, false);
  assert.equal(tight.speedChain.lastBattleMin, 151);
  assert.ok(
    tight.speedChain.misses.some((m) => m.includes("低於下限 121")),
    "要回報最後一隻面板速度低於下限",
  );
  const lastUnit = tight.units.find((u) => u.unitId === 9303);
  assert.ok(lastUnit.misses.some((m) => m.type === "chain" && m.detail.includes("低於下限 121")));
  assert.equal(lastUnit.status, "partial");
  assert.equal(tight.speedChain.rows[2].panelSpd, 120, "拉高下限時仍保留最接近的合法差距配法");
});

check("rtaWish: 速度鏈特定魔靈面板速度下限／上限（指定中間魔靈）", () => {
  // 三隻基礎速度 100；符文面板 142／131／120；加成 +10／+20／+30
  // → 唯一符合相鄰差距 1–2 的配法：戰鬥速度 152／151／150，面板 142／131／120。
  const monsters = new Map([
    [1, wishMonster(1, "MidA", 100)],
    [2, wishMonster(2, "MidB", 100)],
    [3, wishMonster(3, "MidC", 100)],
  ]);
  const runes = [
    ...wishSpeedRuneSet(3501, 42),
    ...wishSpeedRuneSet(3511, 31),
    ...wishSpeedRuneSet(3521, 20),
  ];
  const account = {
    runes,
    artifacts: [],
    units: [
      { id: 9501, master: 1, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
      { id: 9502, master: 2, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
      { id: 9503, master: 3, stars: 6, level: 40, runes: [], artifacts: [], locked: false },
    ],
    rta: { loadouts: {}, favorites: [9501, 9502, 9503] },
  };
  const wish = { ...createEmptyRtaWish(), min: { spd: 1 } };
  const wishes = { 9501: wish, 9502: wish, 9503: wish };
  const base = {
    order: [9501, 9502, 9503],
    gapMin: 1,
    gapMax: 2,
    lastPanelMin: 0,
    battleBonus: { 9501: 10, 9502: 20, 9503: 30 },
  };

  // 中間第 2 隻指定精確面板 131（下限＝上限），第 3 隻下限 120 → 本來就符合的鏈要達成
  const exact = planRtaWishes(account, monsters, [9501, 9502, 9503], wishes, {
    speedChain: { ...base, unitLimits: { 9502: { min: 131, max: 131 }, 9503: { min: 120, max: 0 } } },
  });
  assert.equal(exact.allOk, true);
  assert.equal(exact.speedChain.ok, true, "特定魔靈的速度限制也要達成");
  assert.deepEqual(exact.speedChain.rows.map((r) => r.panelSpd), [142, 131, 120]);
  assert.equal(exact.speedChain.rows[0].panelMin, 0);
  assert.equal(exact.speedChain.rows[1].panelMin, 131);
  assert.equal(exact.speedChain.rows[1].panelMax, 131);
  assert.equal(exact.speedChain.rows[1].speedOk, true);
  assert.equal(exact.speedChain.rows[2].panelMin, 120);
  assert.equal(exact.speedChain.rows[2].speedOk, true);
  assert.ok(exact.speedChain.rows.every((r) => r.speedOk === true));

  // 中間第 2 隻下限拉到 133（這組符文沒有 133 的面板）→ 回報低於指定下限，第 2 隻變成部分達成
  const tooHigh = planRtaWishes(account, monsters, [9501, 9502, 9503], wishes, {
    speedChain: { ...base, unitLimits: { 9502: { min: 133, max: 0 } } },
  });
  assert.equal(tooHigh.speedChain.ok, false);
  assert.equal(tooHigh.speedChain.rows[1].panelMin, 133);
  assert.equal(tooHigh.speedChain.rows[1].speedOk, false);
  assert.ok(tooHigh.speedChain.misses.some((m) => m.includes("低於指定下限 133")));
  const midUnit = tooHigh.units.find((u) => u.unitId === 9502);
  assert.equal(midUnit.status, "partial");
  assert.ok(midUnit.misses.some((m) => m.type === "chain" && m.detail.includes("低於指定下限 133")));
  assert.ok(tooHigh.speedChain.rows.every((r) => r.battleSpd != null && r.gapOk), "相鄰差距仍要符合");

  // 中間第 2 隻上限壓到 100（低於目前 131）→ 回報高於指定上限
  const tooLow = planRtaWishes(account, monsters, [9501, 9502, 9503], wishes, {
    speedChain: { ...base, unitLimits: { 9502: { min: 0, max: 100 } } },
  });
  assert.equal(tooLow.speedChain.ok, false);
  assert.equal(tooLow.speedChain.rows[1].panelMax, 100);
  assert.equal(tooLow.speedChain.rows[1].speedOk, false);
  assert.ok(tooLow.speedChain.misses.some((m) => m.includes("高於指定上限 100")));
  assert.ok(
    tooLow.units
      .find((u) => u.unitId === 9502)
      .misses.some((m) => m.type === "chain" && m.detail.includes("高於指定上限 100")),
  );
});

check("rtaWish: 已儲存計算結果的清理、快照保存、上限與 Deck 同步", () => {
  const monster = wishMonster(4, "SavedA", 100);
  const runes = [...wishRuneSet(4001, 13, { 1: [[8, 5]] }), ...wishRuneSet(4011, 15, { 1: [[8, 5]] })];
  const account = {
    runes,
    artifacts: [],
    units: [{ id: 9401, master: 4, stars: 6, level: 40, runes: [], artifacts: [], locked: false }],
    rta: { loadouts: {}, favorites: [9401] },
  };
  const monsters = new Map([[4, monster]]);
  const wish = { ...createEmptyRtaWish(), set4: 13, set2: 15, min: { spd: 147 } };
  const result = planRtaWishes(account, monsters, [9401], { 9401: wish });
  assert.equal(result.allOk, true);
  assert.ok(createRtaWishSavedPlanId().startsWith("wish_"));
  assert.equal(cleanRtaWishSavedPlans(null).length, 0);
  assert.equal(cleanRtaWishSavedPlans("bad").length, 0);
  assert.equal(cleanRtaWishSavedPlans([{ result: { units: [] } }, { result: null }, 42]).length, 0, "壞資料或沒有單位要丟棄");

  const now = 1_000_000;
  const saved = cleanRtaWishSavedPlans([
    { id: "old", savedAt: now, wishes: { 9401: wish }, result },
    { id: "bad", savedAt: now + 1, result: { units: [] } },
    { id: "new", savedAt: now + 5000, wishes: { 9401: wish }, result: { ...result, poolSize: 999 } },
    { id: "new", savedAt: now + 6000, wishes: {}, result },
  ]);
  assert.deepEqual(saved.map((p) => p.id), ["new", "old"], "依儲存時間新到舊、id 去重、丟掉壞資料");
  assert.equal(saved[0].savedAt, now + 5000);
  assert.equal(saved[0].result.poolSize, 999);
  assert.equal(saved[0].result.units[0].unitId, 9401);
  assert.equal(saved[0].result.units[0].runeIds.length, 6);
  assert.ok(saved[0].result.units[0].stats.spd >= 147);
  assert.equal(saved[0].result.units[0].status, "ok");
  assert.equal(saved[0].result.okCount, 1);
  assert.equal(saved[0].wishes[9401].set4, 13, "條件快照要保留");
  assert.equal(saved[1].result.speedChain, undefined, "沒有速度鏈時不憑空產生");

  // 超過上限只留最新 8 筆
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, savedAt: now + i * 1000, wishes: {}, result }));
  const capped = cleanRtaWishSavedPlans(many);
  assert.equal(capped.length, RTA_WISH_SAVED_PLANS_MAX);
  assert.equal(capped[0].id, "p11");
  assert.equal(capped[capped.length - 1].id, "p4");

  // 速度鏈結果也要一起保存
  const chained = planRtaWishes(account, monsters, [9401], { 9401: wish }, {
    speedChain: { order: [9401], gapMin: 1, gapMax: 2, lastPanelMin: 145, battleBonus: { 9401: 20 } },
  });
  assert.equal(chained.speedChain.ok, true);
  const savedChain = cleanRtaWishSavedPlans([{ id: "c1", savedAt: now, wishes: { 9401: wish }, result: chained }])[0];
  assert.equal(savedChain.result.speedChain.ok, true);
  assert.equal(savedChain.result.speedChain.lastPanelMin, 145);
  assert.equal(savedChain.result.speedChain.lastBattleMin, 165);
  assert.equal(savedChain.result.speedChain.rows[0].bonus, 20);
  assert.equal(savedChain.result.speedChain.rows[0].battleSpd, savedChain.result.speedChain.rows[0].panelSpd + 20);
  assert.equal(savedChain.result.speedChain.rows[0].gapToNext, null);
  assert.equal(savedChain.result.speedChain.rows[0].panelMin, 145);
  assert.equal(savedChain.result.speedChain.rows[0].panelMax, 0);
  assert.equal(savedChain.result.speedChain.rows[0].speedOk, true);

  // 存到 deck：正規化、舊存檔補空陣列、removePoolUnits 不刪已儲存結果、雲端合併保留
  const deck = engine.createEmptyDeck();
  assert.deepEqual(deck.wishSavedPlans, []);
  const deckSaved = engine.normalizeRtaDeckState({ ...deck, pool: [9401], wishSavedPlans: saved });
  assert.deepEqual(deckSaved.wishSavedPlans.map((p) => p.id), ["new", "old"]);
  assert.equal(engine.normalizeRtaDeckState({ ...deck }).wishSavedPlans.length, 0, "舊存檔沒有已儲存結果時補空陣列");
  const afterRemove = engine.removePoolUnits(deckSaved, [9401]);
  assert.equal(afterRemove.pool.length, 0);
  assert.deepEqual(afterRemove.wishSavedPlans.map((p) => p.id), ["new", "old"], "移除常用魔靈不會刪掉已儲存結果");

  const local = {
    version: 1,
    activeId: "d1",
    decks: [{ id: "d1", name: "Deck", deck: { ...deck, wishSavedPlans: saved.slice(0, 1) }, createdAt: 1, updatedAt: 100 }],
  };
  const remote = {
    version: 1,
    activeId: "d1",
    decks: [{ id: "d1", name: "Deck", deck: { ...deck, wishSavedPlans: saved }, createdAt: 1, updatedAt: 200 }],
  };
  // 本機不是全新空白（有已儲存結果），同一個 Deck 要用 updatedAt 較新的遠端
  const merged = mergeRtaDeckLibraries(local, remote);
  assert.equal(merged.decks[0].updatedAt, 200);
  assert.equal(merged.decks[0].deck.wishSavedPlans.length, 2);
  // 只有已儲存結果的 Deck 不可被當成全新空白清單而被遠端覆蓋
  const onlySaved = {
    version: 1,
    activeId: "d1",
    decks: [
      {
        id: "d1",
        name: engine.RTA_DECK_DEFAULT_NAME,
        deck: { ...engine.createEmptyDeck(), wishSavedPlans: saved.slice(0, 1) },
        createdAt: 1,
        updatedAt: 300,
      },
    ],
  };
  const keep = mergeRtaDeckLibraries(onlySaved, {
    version: 1,
    activeId: "d2",
    decks: [{ id: "d2", name: "Other", deck: engine.createEmptyDeck(), createdAt: 1, updatedAt: 50 }],
  });
  assert.ok(keep.decks.some((d) => d.id === "d1"), "有已儲存結果的 Deck 要保留");
});

check("rtaDecks: 多個 RTA Deck 儲存、切換與舊版遷移", () => {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  try {
    // 舊版只有單一 RTA Deck 的資料 → 自動變成第一個 Deck
    const legacy = {
      ...engine.createEmptyDeck(),
      pool: [111, 222],
      wishes: { 111: { ...createEmptyRtaWish(), set4: 13, set2: 15 } },
    };
    engine.saveRtaDeck("deckkey", legacy);
    assert.equal(globalThis.localStorage.getItem(`deckkey${RTA_DECK_LIBRARY_SUFFIX}`), null);
    const lib = loadRtaDeckLibrary("deckkey");
    assert.equal(lib.decks.length, 1);
    assert.equal(lib.decks[0].name, "我的 RTA Deck");
    assert.deepEqual(lib.decks[0].deck.pool, [111, 222]);
    assert.equal(lib.decks[0].deck.wishes[111].set4, 13);
    assert.equal(lib.activeId, lib.decks[0].id);
    assert.ok(globalThis.localStorage.getItem(`deckkey${RTA_DECK_LIBRARY_SUFFIX}`), "遷移後會寫入新的 Deck 清單");

    // 新增第二個 Deck、改名、切換後再讀取
    const id2 = newRtaDeckId();
    const lib2 = {
      ...lib,
      activeId: id2,
      decks: [
        ...lib.decks,
        {
          id: id2,
          name: sanitizeRtaDeckName("  我的暴走隊  "),
          deck: { ...engine.createEmptyDeck(), pool: [333] },
          createdAt: 1,
          updatedAt: 2,
        },
      ],
    };
    saveRtaDeckLibrary("deckkey", lib2);
    const loaded = loadRtaDeckLibrary("deckkey");
    assert.equal(loaded.decks.length, 2);
    assert.equal(loaded.activeId, id2);
    assert.equal(activeRtaDeckEntry(loaded).name, "我的暴走隊");
    assert.deepEqual(activeRtaDeckEntry(loaded).deck.pool, [333]);
    assert.deepEqual(loaded.decks[0].deck.pool, [111, 222], "原本的 Deck 不受影響");

    // 名稱清理
    assert.equal(sanitizeRtaDeckName("   "), "我的 RTA Deck");
    assert.equal(sanitizeRtaDeckName("x".repeat(80)).length, 40);
    assert.equal(sanitizeRtaDeckName("", "備用名稱"), "備用名稱");
  } finally {
    if (prev === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prev;
  }
});

check("rtaDecks: 雲端清單合併（跨裝置同步）", () => {
  assert.equal(parseRtaDeckLibrary(null), null);
  assert.equal(parseRtaDeckLibrary({ decks: [] }), null);
  const now = Date.now();
  const makeDeck = (id, name, updatedAt, pool = [1]) => ({
    id,
    name,
    deck: { ...engine.createEmptyDeck(), pool },
    createdAt: now - 1000,
    updatedAt,
  });
  const localPristine = {
    version: 1,
    activeId: "d_local_empty",
    decks: [makeDeck("d_local_empty", "我的 RTA Deck", now, [])],
  };
  const remoteWater = {
    version: 1,
    activeId: "d_water",
    decks: [makeDeck("d_water", "RTA deck 水雙子核心", now)],
  };
  const adopted = mergeRtaDeckLibraries(localPristine, remoteWater);
  assert.equal(adopted.decks.length, 1, "全新空白本機清單要直接採用雲端清單");
  assert.equal(adopted.activeId, "d_water");
  assert.equal(adopted.decks[0].name, "RTA deck 水雙子核心");

  const local = {
    version: 1,
    activeId: "d_a",
    decks: [makeDeck("d_a", "舊名字", now - 500), makeDeck("d_local", "本機新增", now - 100)],
  };
  const remote = {
    version: 1,
    activeId: "d_remote_only",
    decks: [makeDeck("d_a", "新名字", now), makeDeck("d_remote_only", "RTA deck 水雙子核心", now - 200)],
  };
  const merged = mergeRtaDeckLibraries(local, remote);
  assert.equal(merged.decks.length, 3, "兩邊獨有的 Deck 都要保留");
  assert.equal(merged.decks.find((d) => d.id === "d_a").name, "新名字", "同 id 以 updatedAt 較新者為準");
  assert.ok(merged.decks.some((d) => d.id === "d_local"));
  assert.ok(merged.decks.some((d) => d.id === "d_remote_only"));
  assert.equal(merged.activeId, "d_a", "activeId 優先維持本機目前選中的 Deck");
  assert.equal(merged.decks.find((d) => d.id === "d_remote_only").name, "RTA deck 水雙子核心");
});

console.log(`\n✅ 全部 ${passed} 項測試通過（配符耗時 ${elapsed} ms）\n`);


