/** RTA 核心 30 隻配符 CLI 的引擎進入點（供 scripts/rta30.mjs 即時打包） */
export * from "../src/lib/rtaCore30";
export { parseAccountJSON } from "../src/lib/parse";
export { runeScore } from "../src/lib/stats";
export { default as MONSTERS } from "../src/data/monsters.json";
