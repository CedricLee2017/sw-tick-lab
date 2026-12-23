/** 測試用進入點：把純邏輯模組打包成 Node 可執行的 ESM */
export * from "../src/lib/optimizer";
export * from "../src/lib/stats";
export * from "../src/lib/damage";
export * from "../src/lib/artifacts";
export * from "../src/lib/artifactReduction";
export * from "../src/lib/rta";
export * from "../src/lib/adCalculator";
export * from "../src/lib/deckSpeed";
export * from "../src/lib/speedTick";
export * from "../src/lib/teamSpeed";
export * from "../src/lib/teamOptimizer";
export * from "../src/lib/teamTemplates";
export * from "../src/lib/teamRoles";
export * from "../src/lib/rtaDeck";
export * from "../src/lib/rtaDecks";
export * from "../src/lib/rtaDeckPlan";
export * from "../src/lib/rtaCore30";
export * from "../src/lib/rtaWish";
export * from "../src/lib/rtaCombo";
export * from "../src/lib/worldBossAdvice";
export * from "../src/lib/worldBossUpgrade";
export {
  GRIND_PROFILES,
  GRIND_ACCEPT_LEVELS,
  GRIND_MAX,
  ANCIENT_GRIND_MAX,
  GRIND_STONE_MAX,
  GRIND_GRADE_LABEL,
  grindMax,
  grindStoneMax,
  grindGradeFor,
  grindStatLabel,
  grindStatSuffix,
  acceptTarget,
  subScore,
  analyzeRune,
  analyzeGrind,
  planScore,
  stoneGain,
  grindCapsFromStock,
  matchingGrindstones,
  planMaterials,
  planWithStock,
  maxScoreWithStock,
} from "../src/lib/grind";
export {
  ENCHANT_SORTS,
  ENCHANT_SCORE_SORTS,
  analyzeEnchant,
  analyzeEnchantScore,
  maxGrindRune,
  sortEnchantScoreTargets,
  enchantGrindMax,
  enchantStatLabel,
  enchantStatSuffix,
  gemMaxValue,
  gemStoneMax,
  gemFitsRune,
  matchingEnchantGems,
  gemValueFromStock,
  grindValueFromStock,
  heldGemLabel,
  heldMaterialsLabel,
  maxScoreWithEnchantStock,
  filterEnchantByStock,
  filterEnchantScoreByStock,
  ENCHANT_MAIN_STATS,
  GEM_GRADE_LABEL,
  projectRune,
  slotAllowsStat,
  sortEnchantTargets,
  ENCHANT_TIERS,
  enchantTierReach,
} from "../src/lib/enchant";
export * from "../src/lib/usage";
export * from "../src/lib/rankings";
export * from "../src/lib/deckSetup";
export * from "../src/lib/librarySync";
export * from "../src/lib/siege";
export * from "../src/lib/siegeBattleCore";
export * from "../src/lib/siegeMatches";
export * from "../src/lib/bestiary";
export * from "../src/lib/features";
export * from "../src/lib/uploadPolicy";
export { parseAccountJSON, exportAccount } from "../src/lib/parse";
export { default as MONSTERS } from "../src/data/monsters.json";
