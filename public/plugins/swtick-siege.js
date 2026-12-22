/*
 * SW Tick Lab — 據點戰紀錄上傳外掛（SWEX）
 *
 * 安裝：
 *   1. 把這個檔案放到 SWEX 的 plugins 資料夾：plugins/swtick-siege.js
 *   2. 重新開啟 SWEX，在 Settings → Plugins 啟用 SwTickSiegeLogger
 *   3. 到 SW Tick Lab「公會 → 據點戰」產生上傳金鑰，貼到外掛設定
 *
 * 這個外掛會上傳「據點戰戰報」：公會成員的進攻紀錄（雙方 3 隻魔靈）與防守紀錄
 * （我方 3 隻防守隊；遊戲不送對手進攻隊時顯示未知），不會上傳帳號存檔、符文庫或聊天內容。
 *
 * 封包流程參考 Cerusa/swgt-swex-plugin（MIT License，Copyright (c) 2020 Cerusa），
 * 但這裡是獨立實作，只把資料送到 SW Tick Lab，不使用 SWGT 的 API、金鑰或服務。
 * 完整授權文字見同目錄的 swtick-siege.LICENSE.txt。
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const zlib = require("zlib");

const pluginName = "SwTickSiegeLogger";
const version = "1.5.9";

module.exports = {
  pluginName,
  version,
  pluginDescription:
    "把據點戰戰報（公會成員的進攻 / 防守紀錄、雙方隊伍、勝負、公會）自動上傳到 SW Tick Lab，並可附上自己進攻隊的符礦快照。",
  defaultConfig: {
    enabled: true,
    siteURL: "https://sw-tick-lab.pages.dev",
    token: "",
    saveToFile: false,
    snapshotBuilds: true,
  },
  defaultConfigDetails: {
    siteURL: { label: "SW Tick Lab 網站網址", type: "input" },
    token: { label: "SW Tick Lab 上傳金鑰（公會 → 據點戰頁面產生）", type: "input" },
    saveToFile: { label: "同時把 3MDC JSON 存到 SWEX 資料夾（備份用）" },
    snapshotBuilds: { label: "上傳自己進攻隊的符文／神器快照（只含那 3 隻魔靈）" },
  },

  init(proxy, config) {
    this.ctx = {
      guildNames: new Map(),
      guildRatings: new Map(),
      wizardGuild: new Map(),
      wizardNames: new Map(),
      pending: [],
      observerDefenses: [],
      observerAttacks: [],
      viewerWizardId: 0,
      /** 登入時快取的帳號存檔；用來把進攻隊的符礦配置一起記錄 */
      account: null,
      /** 從遊戲封包看到的隊伍符礦（隊友進攻 / 防守、戰鬥開始的雙方） */
      builds: this.loadBuildCache(config),
      /** 最近處理過的戰鬥，之後補到符礦時可以重新上傳 */
      recentBattles: [],
      /** GetGuildSiegeStatusInfo 的賽季資訊 */
      season: null,
      /** 目前這場據點戰的三方公會與分數 */
      currentMatch: null,
      matchInfos: new Map(),
      /** 賽季獎牌（key = `siege_id:guild_id`；只有自己公會的 guildsiege_score_var） */
      medals: new Map(),
      /** 對局摘要最近上傳時間（避免每次封包都打一次 API；分數會變，所以用時間節流） */
      matchUploads: new Map(),
      seen: new Set(),
      warned: false,
    };

    const commands = [
      // 登入時的快取（含 unit_list / runes / artifacts），用來做符礦快照
      "HubUserLogin",
      "GuestLogin",
      "GetGuildSiegeMatchupInfo",
      "GetGuildSiegeMatchupInfoForFinished",
      "GetGuildSiegeStatusInfo",
      "GetGuildSiegeRankingInfo",
      "BattleGuildSiegeStart_v2",
      "BattleGuildSiegeStartSuccess",
      "BattleGuildSiegeResult",
      "getGuildSiegeMatchBattleLogSummary_v2",
      "SetGuildSiegeBattleReplayData",
      "GetGuildSiegeBattleReplayData",
      // 遊戲內「據點進攻 / 防守紀錄」與戰報
      "GetGuildSiegeBaseDefenseUnitList",
      "GetGuildSiegeBaseDefenseUnitListPreset",
      "GetGuildSiegeDefenseDeckByWizardId",
      "GetGuildSiegeDefenseDeckListAlly",
      "GetGuildSiegeAttackUnitListInBattle",
      "GetGuildSiegeAttackUnitInfoInBattle",
      "GetGuildSiegeBattleLog",
      "GetGuildSiegeBattleLogByWizardId",
      "GetGuildSiegeBattleLogByDeckId",
      // 賽季紀錄：真正的賽季獎牌（guildsiege_score_var）在這裡
      "GetGuildSiegeMatchLog",
      "getGuildSiegeMatchResult",
      "GetGuildSiegeMatchResult",
    ];

    for (const command of commands) {
      proxy.on(command, (req, resp) => {
        try {
          this.process(command, proxy, config, req || {}, resp || {});
        } catch (err) {
          this.log(proxy, "debug", `處理 ${command} 失敗：${err && err.message ? err.message : err}`);
        }
      });
    }
    // 額外監聽所有封包：在遊戲內點開任何玩家（含隊友進攻紀錄）的魔靈詳情時，
    // 回應內會帶有該魔靈當時的符文／神器（unit_info 含 wizard_id），這裡自動抓成快照。
    proxy.on("apiCommand", (req, resp) => {
      try {
        this.ingestAnyGear(proxy, config, req || {}, resp || {});
      } catch (err) {
        this.log(proxy, "debug", `掃描符文資料失敗：${err && err.message ? err.message : err}`);
      }
    });
    this.log(proxy, "success", `已啟用 SwTickSiegeLogger ${version}`);
  },

  cfg(config) {
    return config?.Config?.Plugins?.[pluginName] || {};
  },

  log(proxy, type, message) {
    try {
      proxy.log({ type, source: "plugin", name: pluginName, message });
    } catch {
      /* ignore */
    }
  },

  num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  },

  text(value) {
    return value == null ? "" : String(value).trim();
  },

  asArray(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object") return Object.values(value);
    return [];
  },

  unitIds(value) {
    return this.asArray(value)
      .map((item) => {
        if (item && typeof item === "object") {
          return this.num(item.unit_master_id ?? item.master ?? item.unit_master ?? item.id);
        }
        return this.num(item);
      })
      .filter((id) => Number.isInteger(id) && id > 0);
  },

  /**
   * 遊戲的 view_battle_deck_info：index 0 = 進攻隊、index 1 = 防守隊。
   * 新舊客戶端可能用陣列或 { "0": [...], "1": [...] } 物件表示，每隻可能是
   * unit_info 或 { unit_info } 包一層；這裡保留原始物件，讓呼叫端可同時取 id 與符文／神器。
   */
  viewDeckUnits(row) {
    const view = row && row.view_battle_deck_info;
    if (!view) return null;
    const pick = (index) => {
      const raw = Array.isArray(view) ? view[index] : view && typeof view === "object" ? view[String(index)] : null;
      return this.asArray(raw).map((item) =>
        item && typeof item === "object" && item.unit_info ? item.unit_info : item,
      );
    };
    return { counter: pick(0), defense: pick(1) };
  },

  viewDecks(row) {
    const units = this.viewDeckUnits(row);
    if (!units) return null;
    const counter = this.unitIds(units.counter);
    const defense = this.unitIds(units.defense);
    // 防守紀錄（log_type 2）只有 index 1；進攻隊是對手隊伍，客戶端拿不到
    if (defense.length !== 3) return null;
    return { counter, defense };
  },

  /** 這份帳號資料是否真的含符文 / 神器（HubUserLogin 的 unit_list 有時只有基本資料） */
  accountHasGear(account) {
    if (!account) return false;
    return this.asArray(account.units).some(
      (unit) =>
        unit &&
        (this.asArray(unit.runes).length > 0 || this.asArray(unit.artifacts).length > 0),
    );
  },

  /** 登入封包包含完整 unit_list（含符文 / 神器），直接快取起來做符礦快照 */
  ingestAccount(proxy, config, resp) {
    const wizardId = this.num(resp.wizard_info?.wizard_id);
    const units = this.asArray(resp.unit_list);
    if (!wizardId || units.length === 0) return;
    this.ctx.viewerWizardId = wizardId;
    const next = {
      wizardId,
      capturedAt: this.num(resp.tvalue) || Math.floor(Date.now() / 1000),
      source: "login",
      units,
    };
    // 只有基本資料、沒有符文 / 神器時不要覆蓋掉之前可用的快照（之後 ensureAccount 會再讀 SWEX 存檔）
    if (!this.accountHasGear(next)) {
      if (!this.ctx.account) this.log(proxy, "debug", "登入封包沒有符文 / 神器，等 SWEX 存檔或戰鬥封包再補進攻快照");
      return;
    }
    this.ctx.account = next;
    this.log(proxy, "debug", `已快取帳號存檔（${units.length} 隻魔靈），據點戰可附上符礦快照`);
    // 登入後把之前已上傳、但還沒有符礦快照的近期進攻紀錄補上（伺服器會補寫 builds）
    this.retryRecentBuilds(proxy, config);
  },

  /**
   * 沒收到 HubUserLogin（例如中途才開 SWEX）時，改讀 SWEX 寫出的
   * `<玩家名稱>-<wizard_id>.json`，取最新的一份。
   */
  ensureAccount(proxy, config) {
    const current = this.ctx.account;
    if (current && this.accountHasGear(current)) return current;
    const filesPath = config?.Config?.App?.filesPath || "";
    const wizardId = this.ctx.viewerWizardId;
    if (!filesPath || !wizardId) return current || null;
    try {
      const suffix = `-${wizardId}.json`;
      let best = null;
      for (const name of fs.readdirSync(filesPath)) {
        if (!name.endsWith(suffix)) continue;
        const full = path.join(filesPath, name);
        const stat = fs.statSync(full);
        if (!best || stat.mtimeMs > best.mtimeMs) best = { full, mtimeMs: stat.mtimeMs };
      }
      if (!best) return current || null;
      const raw = JSON.parse(fs.readFileSync(best.full, "utf8"));
      const units = this.asArray(raw.unit_list);
      if (units.length === 0) return current || null;
      const next = {
        wizardId,
        capturedAt: Math.floor(best.mtimeMs / 1000),
        source: "save",
        units,
      };
      if (!this.accountHasGear(next)) return current || null;
      this.ctx.account = next;
      this.log(proxy, "debug", `已讀取存檔做符礦快照：${path.basename(best.full)}`);
      return this.ctx.account;
    } catch (err) {
      this.log(proxy, "debug", `讀取存檔失敗，這次不附符礦：${err.message || err}`);
      return current || null;
    }
  },

  /** 只保留顯示符礦需要的欄位，避免把整份 10MB 存檔塞進上傳資料 */
  slimUnit(unit) {
    return {
      unit_id: this.num(unit.unit_id),
      unit_master_id: this.num(unit.unit_master_id),
      unit_level: this.num(unit.unit_level),
      class: this.num(unit.class),
      con: this.num(unit.con),
      atk: this.num(unit.atk),
      def: this.num(unit.def),
      spd: this.num(unit.spd),
      resist: this.num(unit.resist),
      accuracy: this.num(unit.accuracy),
      critical_rate: this.num(unit.critical_rate),
      critical_damage: this.num(unit.critical_damage),
      skills: this.asArray(unit.skills),
      runes: this.asArray(unit.runes).map((r) => ({
        rune_id: this.num(r.rune_id),
        slot_no: this.num(r.slot_no),
        rank: this.num(r.rank),
        class: this.num(r.class),
        set_id: this.num(r.set_id),
        upgrade_limit: this.num(r.upgrade_limit),
        upgrade_curr: this.num(r.upgrade_curr),
        pri_eff: this.asArray(r.pri_eff),
        prefix_eff: this.asArray(r.prefix_eff),
        sec_eff: this.asArray(r.sec_eff),
        ancient: Boolean(r.ancient),
      })),
      artifacts: this.asArray(unit.artifacts).map((a) => ({
        rid: this.num(a.rid ?? a.artifact_id),
        type: this.num(a.type),
        attribute: this.num(a.attribute),
        unit_style: this.num(a.unit_style),
        pri_effect: this.asArray(a.pri_effect),
        sec_effects: this.asArray(a.sec_effects),
        level: this.num(a.level),
        rank: this.num(a.rank),
        natural_rank: this.num(a.natural_rank),
        locked: Boolean(a.locked),
      })),
    };
  },

  /**
   * 依進攻隊的 master id 找帳號裡的魔靈。
   * 戰鬥紀錄只有 master id；同一隻有多個副本時，先挑符文最多、
   * 等級最高的一隻，並用 ambiguous 標記讓前端知道不一定是實際那隻。
   */
  buildSnapshot(proxy, config, masters) {
    const account = this.ensureAccount(proxy, config);
    if (!account) return null;
    const units = this.asArray(account.units);
    const picked = [];
    for (const master of masters) {
      const matches = units.filter((unit) => this.num(unit.unit_master_id) === master);
      if (matches.length === 0) continue;
      matches.sort((a, b) => {
        const runeDiff = this.asArray(b.runes).length - this.asArray(a.runes).length;
        if (runeDiff) return runeDiff;
        const levelDiff = this.num(b.unit_level) - this.num(a.unit_level);
        if (levelDiff) return levelDiff;
        return this.num(a.unit_id) - this.num(b.unit_id);
      });
      const unit = matches[0];
      picked.push({
        master,
        copies: matches.length,
        ambiguous: matches.length > 1,
        unit: this.slimUnit(unit),
      });
    }
    if (picked.length === 0) return null;
    return {
      capturedAt: account.capturedAt,
      source: account.source,
      units: picked,
    };
  },

  /** 由封包裡的完整 unit 物件建立快照（符文 / 神器都在 unit.runes / unit.artifacts） */
  snapshotFromUnits(units, source, capturedAt) {
    const list = this.asArray(units).filter((unit) => unit && this.num(unit.unit_master_id));
    if (list.length === 0) return null;
    // 敵方防守的 unit_info 有時只有基本資料、runes / artifacts 是空陣列；
    // 這種就不要存成「空符礦」，避免介面顯示錯誤。
    const hasGear = list.some(
      (unit) => this.asArray(unit.runes).length > 0 || this.asArray(unit.artifacts).length > 0,
    );
    if (!hasGear) return null;
    return {
      capturedAt: capturedAt || Math.floor(Date.now() / 1000),
      source,
      units: list.slice(0, 3).map((unit) => ({
        master: this.num(unit.unit_master_id),
        copies: 1,
        ambiguous: false,
        unit: this.slimUnit(unit),
      })),
    };
  },

  loadBuildCache(config) {
    const filesPath = config?.Config?.App?.filesPath || "";
    if (!filesPath) return [];
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(filesPath, "swtick-build-cache.json"), "utf8"));
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((row) => row && row.key && row.wizardId && row.snapshot && Array.isArray(row.snapshot.units))
        .slice(0, 300);
    } catch {
      return [];
    }
  },

  saveBuildCache(config) {
    const filesPath = config?.Config?.App?.filesPath || "";
    if (!filesPath) return;
    try {
      fs.writeFileSync(
        path.join(filesPath, "swtick-build-cache.json"),
        JSON.stringify(this.ctx.builds.slice(0, 400)),
        "utf8",
      );
    } catch {
      /* 快取寫入失敗不影響上傳 */
    }
  },

  /** 依 wizard_id + master id 記住一份快照，之後戰報出現同一隊時直接補上 */
  storeBuild(proxy, config, wizardId, snapshot, opts = {}) {
    if (this.cfg(config).snapshotBuilds === false) return;
    if (wizardId == null || wizardId < 0 || !snapshot || snapshot.units.length === 0) return;
    const masters = snapshot.units.map((unit) => unit.master).sort((a, b) => a - b).join("-");
    const key = `${wizardId}|${masters}`;
    const existingIndex = this.ctx.builds.findIndex((row) => row.key === key);
    if (existingIndex >= 0) {
      const existing = this.ctx.builds[existingIndex];
      if (existing.snapshot.capturedAt > snapshot.capturedAt) return;
      this.ctx.builds.splice(existingIndex, 1);
    }
    this.ctx.builds.unshift({ key, wizardId, snapshot });
    this.ctx.builds = this.ctx.builds.slice(0, 400);
    if (opts.batch) return;
    this.saveBuildCache(config);
    this.log(proxy, "debug", `已記錄符礦快照：${wizardId}（${snapshot.source}）`);
    this.retryRecentBuilds(proxy, config);
  },

  findBuild(wizardId, masters) {
    const list = this.asArray(masters).map((id) => this.num(id)).filter((id) => id > 0);
    if (!wizardId || list.length === 0) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const key = `${wizardId}|${sorted.join("-")}`;
    const exact = this.ctx.builds.find((row) => row.key === key)?.snapshot || null;
    if (exact) return exact;
    // 只有個別魔靈快照時（例如逐隻點開隊友進攻紀錄的魔靈詳情），把三隻拼成一隊快照
    const picked = [];
    let capturedAt = 0;
    for (const master of sorted) {
      let best = null;
      for (const row of this.ctx.builds) {
        // wizardId = 0 是無法判斷玩家時的通用快照，只在找不到同玩家資料時墊底使用
        if (row.wizardId !== wizardId && row.wizardId !== 0) continue;
        const unit = this.asArray(row.snapshot && row.snapshot.units).find((item) => item && item.master === master);
        if (!unit) continue;
        const better =
          !best ||
          (row.wizardId === wizardId && best.wizardId !== wizardId) ||
          ((row.snapshot.capturedAt || 0) > (best.snapshot.capturedAt || 0) &&
            (row.wizardId === wizardId) === (best.wizardId === wizardId));
        if (better) best = row;
      }
      if (!best) return null;
      const unit = this.asArray(best.snapshot.units).find((item) => item && item.master === master);
      picked.push(unit);
      capturedAt = Math.max(capturedAt, best.snapshot.capturedAt || 0);
    }
    return { capturedAt, source: "unit-view", units: picked };
  },

  /**
   * 掃描任何封包（例如點開隊友進攻紀錄的魔靈詳情）內含符文／神器的 unit_info；
   * 依 wizard_id 存成個別魔靈快照，之後 findBuild 會自動組成三人隊伍並補寫到戰報。
   */
  ingestAnyGear(proxy, config, req, resp) {
    if (!resp || typeof resp !== "object") return;
    const command = this.text(resp.command || req.command);
    if (command === "HubUserLogin" || command === "GuestLogin") return;
    if (this.cfg(config).snapshotBuilds === false) return;
    const isReplay = /Replay/i.test(command);
    const fallbackWizardId =
      this.num(resp.wizard_info && resp.wizard_info.wizard_id) ||
      this.num(resp.wizard_id) ||
      this.num(req && req.target_wizard_id) ||
      0;
    const units = [];
    let gearSeen = 0;
    let visited = 0;
    const seen = new Set();
    const maxDepth = isReplay ? 18 : 10;
    const maxVisited = isReplay ? 150000 : 20000;
    const tryDecodeText = (text) => {
      const trimmed = text.trim();
      if (!trimmed || trimmed.length < 12) return null;
      const head = trimmed[0];
      if (head === "{" || head === "[") return trimmed;
      // 有些 replay_data 是 base64（可能再包一層 zlib / gzip）
      if (!/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) return null;
      try {
        let buf = Buffer.from(trimmed, "base64");
        if (buf.length < 8) return null;
        if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
        else if ((buf[0] === 0x78 && (buf[1] === 0x9c || buf[1] === 0xda || buf[1] === 0x01))) buf = zlib.inflateSync(buf);
        else if (buf.length > 4 && buf[0] === 0x28 && buf[1] === 0xb5 && buf[2] === 0x2f && buf[3] === 0xfd) buf = zlib.brotliDecompressSync(buf);
        const out = buf.toString("utf8");
        const first = out.trim()[0];
        return first === "{" || first === "[" ? out : null;
      } catch {
        return null;
      }
    };
    const walk = (node, depth) => {
      if (node == null || depth > maxDepth || visited > maxVisited || units.length >= 120) return;
      if (typeof node === "string") {
        // 有些 replay 封包把 replay_data 包成 JSON 字串（或 base64 + zlib），先解析再掃
        if (node.length > 10 && node.length < 5_000_000) {
          const decoded = tryDecodeText(node);
          if (decoded) {
            try {
              walk(JSON.parse(decoded), depth + 1);
            } catch {
              /* not JSON */
            }
          }
        }
        return;
      }
      if (typeof node !== "object") return;
      visited += 1;
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }
      const master = this.num(
        node.unit_master_id ?? node.master_id ?? node.unit_master ?? node.master,
      );
      if (master > 0) {
        const runes = this.asArray(node.runes ?? node.rune_list);
        const artifacts = this.asArray(node.artifacts ?? node.artifact_list);
        if (runes.length > 0 || artifacts.length > 0) {
          gearSeen += 1;
          const wizardId = this.num(node.wizard_id) || fallbackWizardId;
          const key = `${wizardId}|${this.num(node.unit_id) || `${master}:${units.length}`}`;
          if (!seen.has(key)) {
            seen.add(key);
            units.push({ wizardId, unit: node });
          }
          return;
        }
      }
      for (const key of Object.keys(node)) {
        if (key === "runes" || key === "artifacts") continue;
        const value = node[key];
        if (value && typeof value === "object") walk(value, depth + 1);
        else if (typeof value === "string") walk(value, depth + 1);
      }
    };
    try {
      walk(resp, 0);
      // 有些封包把隊伍資料放在請求端；回應沒抓到時也掃一下 request
      if (units.length === 0 && req && typeof req === "object") walk(req, 0);
    } catch {
      return;
    }
    if (units.length === 0) {
      if (gearSeen > 0) {
        this.log(proxy, "warning", `在 ${command || "封包"} 看到 ${gearSeen} 個含符文／神器的單位，但無法辨識魔靈編號`);
      } else if (isReplay) {
        const shape = (obj) =>
          Object.keys(obj || {})
            .slice(0, 12)
            .map((key) => {
              const value = obj[key];
              if (Array.isArray(value)) return `${key}:array(${value.length})`;
              if (typeof value === "string") return `${key}:string(${value.length})`;
              if (value && typeof value === "object") return `${key}:object(${Object.keys(value).slice(0, 8).join("/")})`;
              return `${key}:${typeof value}`;
            })
            .join(", ");
        let extra = "";
        const rd = resp.replay_data;
        if (typeof rd === "string" && rd) {
          extra += ` replay_data.head=${JSON.stringify(rd.slice(0, 100))}`;
        }
        const info = resp.replay_info && typeof resp.replay_info === "object" ? resp.replay_info : null;
        if (info) {
          extra += ` replay_info=[${shape(info)}]`;
          const bi = info.battle_info && typeof info.battle_info === "object" ? info.battle_info : null;
          if (bi) extra += ` battle_info=[${shape(bi)}]`;
        }
        this.log(
          proxy,
          "info",
          `掃描 ${command} 未找到符文資料：resp=[${shape(resp)}]${extra}${req && Object.keys(req).length ? ` req=[${shape(req)}]` : ""}`,
        );
      }
      return;
    }
    const capturedAt = this.num(resp.tvalue) || Math.floor(Date.now() / 1000);
    let stored = 0;
    const byWizard = new Map();
    for (const item of units) {
      const snapshot = this.snapshotFromUnits([item.unit], "unit-view", capturedAt);
      if (!snapshot) continue;
      this.storeBuild(proxy, config, item.wizardId, snapshot, { batch: true });
      stored += 1;
      const group = byWizard.get(item.wizardId) || [];
      group.push(item.unit);
      byWizard.set(item.wizardId, group);
    }
    if (stored === 0) {
      if (gearSeen > 0) this.log(proxy, "warning", `從 ${command || "封包"} 找到符文資料但無法建立快照`);
      return;
    }
    // replay 封包一次會有雙方各 3 隻；組成一隊快照後直接送到雲端補寫到符合的戰報，
    // 不依賴玩家是否剛好在同一次 SWEX 工作階段開過戰報列表。
    const patchSnapshots = [];
    if (isReplay) {
      for (const [wizardId, groupUnits] of byWizard) {
        if (groupUnits.length !== 3) continue;
        const teamSnapshot = this.snapshotFromUnits(groupUnits, "unit-view", capturedAt);
        if (!teamSnapshot) continue;
        this.storeBuild(proxy, config, wizardId, teamSnapshot, { batch: true });
        patchSnapshots.push({
          wizardId,
          masters: teamSnapshot.units.map((unit) => unit.master),
          snapshot: teamSnapshot,
        });
      }
    }
    this.saveBuildCache(config);
    const byPlayer = new Map();
    for (const item of units) {
      const key = item.wizardId || 0;
      byPlayer.set(key, (byPlayer.get(key) || 0) + 1);
    }
    const playerSummary = [...byPlayer.entries()]
      .slice(0, 6)
      .map(([id, count]) => `${id || "?"}:${count}`)
      .join(", ");
    this.log(
      proxy,
      "info",
      `已從 ${command || "封包"} 取得 ${stored} 隻魔靈的符文／神器快照（玩家 ${playerSummary}）`,
    );
    this.retryRecentBuilds(proxy, config);
    if (patchSnapshots.length > 0) this.patchBuildSnapshots(proxy, config, patchSnapshots);
  },

  /** 直接把隊伍快照送到雲端，補寫到雙方 wizard_id 與三名魔靈都吻合的戰報紀錄 */
  patchBuildSnapshots(proxy, config, snapshots) {
    if (!snapshots || snapshots.length === 0) return;
    const opts = this.cfg(config);
    const site = this.text(opts.siteURL).replace(/\/+$/, "");
    const token = this.text(opts.token);
    if (!site || !token) return;
    this.post(`${site}/api/siege/builds`, token, { snapshots }, (err, status, body) => {
      if (err) {
        this.log(proxy, "warning", `補寫雲端戰報快照失敗：${err.message || err}`);
        return;
      }
      if (status >= 200 && status < 300) {
        let filled = 0;
        try {
          filled = this.num(JSON.parse(body).filled);
        } catch {
          /* ignore */
        }
        this.log(proxy, "success", `已補寫 ${filled} 場戰報的符文／神器快照`);
      } else {
        this.log(proxy, "warning", `補寫雲端戰報快照失敗：HTTP ${status} ${body || ""}`.trim());
      }
    });
  },

  /** 進入 replay 畫面時抓取雙方隊伍符文，並嘗試對應到已看過的戰報補上快照 */
  ingestReplayData(proxy, config, req, resp) {
    // 符文擷取由 apiCommand 的 ingestAnyGear 處理；這裡在取得快照後立即重試近期戰報補傳
    this.retryRecentBuilds(proxy, config);
  },

  /** 把已知的符礦快照補到戰鬥紀錄；自己的紀錄最後才用本機存檔推測 */
  attachBuilds(proxy, config, battle) {
    if (!battle) return;
    if (!battle.counter_builds) {
      const cached = this.findBuild(battle.wizard_id, battle.counter?.units || []);
      if (cached) battle.counter_builds = cached;
      else if (battle.wizard_id === this.ctx.viewerWizardId && battle.counter?.units?.length) {
        const saved = this.buildSnapshot(proxy, config, battle.counter.units);
        if (saved) battle.counter_builds = saved;
      }
    }
    if (!battle.defense_builds) {
      const cached = this.findBuild(battle.opp_wizard_id, battle.defense?.units || []);
      if (cached) battle.defense_builds = cached;
    }
  },

  rememberBattle(battle) {
    if (!battle) return;
    const key = this.battleKeyOf(battle);
    const index = this.ctx.recentBattles.findIndex((row) => this.battleKeyOf(row) === key);
    if (index >= 0) this.ctx.recentBattles.splice(index, 1);
    this.ctx.recentBattles.unshift(battle);
    if (this.ctx.recentBattles.length > 500) this.ctx.recentBattles.pop();
  },

  /** 先開戰報、之後才在遊戲裡查看隊伍符礦時，補上快照並重新上傳 */
  retryRecentBuilds(proxy, config) {
    if (this.cfg(config).snapshotBuilds === false) return;
    let count = 0;
    for (const battle of [...this.ctx.recentBattles]) {
      const before = Boolean(battle.counter_builds) + Boolean(battle.defense_builds);
      this.attachBuilds(proxy, config, battle);
      const after = Boolean(battle.counter_builds) + Boolean(battle.defense_builds);
      if (after > before) {
        this.ctx.seen.delete(this.battleKeyOf(battle));
        this.send(proxy, config, battle);
        count++;
      }
    }
    if (count > 0) this.log(proxy, "debug", `已補上 ${count} 場據點戰符礦快照，重新上傳`);
  },

  /** 遊戲內攻擊隊伍：response 的 target_unit_info 是 3 隻完整魔靈（含符文 / 神器） */
  ingestAttackUnitInfo(proxy, config, req, resp) {
    const units = this.asArray(resp.target_unit_info);
    if (units.length === 0) return;
    const wizardId = this.num(units[0]?.wizard_id) || this.num(req.target_wizard_id);
    const snapshot = this.snapshotFromUnits(units, "attack-view", this.num(resp.tvalue));
    if (snapshot) this.storeBuild(proxy, config, wizardId, snapshot);
  },

  /** 遊戲內隊友防守：defense_deck_list 每個 deck 的 target_unit_info 也是完整魔靈 */
  ingestDefenseAlly(proxy, config, resp) {
    const decks = resp.defense_deck_list;
    const list = Array.isArray(decks) ? decks : Object.values(decks || {});
    for (const deck of list) {
      const units = this.asArray(deck?.target_unit_info);
      if (units.length === 0) continue;
      const wizardId = this.num(units[0]?.wizard_id);
      const snapshot = this.snapshotFromUnits(units, "defense-view", this.num(resp.tvalue));
      if (snapshot) this.storeBuild(proxy, config, wizardId, snapshot);
    }
  },

  process(command, proxy, config, req, resp) {
    if (this.num(req.wizard_id)) this.ctx.viewerWizardId = this.num(req.wizard_id);
    const actual = resp.command || req.command || command;
    if (actual === "HubUserLogin" || actual === "GuestLogin") return this.ingestAccount(proxy, config, resp);
    if (actual === "GetGuildSiegeMatchupInfo" || actual === "GetGuildSiegeMatchupInfoForFinished") {
      this.ingestContext(resp);
      return this.sendMatches(proxy, config, resp, true);
    }
    if (actual === "GetGuildSiegeStatusInfo") return this.ingestStatus(resp);
    if (actual === "GetGuildSiegeRankingInfo") return this.ingestRanking(resp);
    if (actual === "BattleGuildSiegeStart_v2") return this.startBattle(proxy, config, resp);
    if (actual === "BattleGuildSiegeResult") return this.finishBattle(proxy, config, req, resp);
    if (actual === "getGuildSiegeMatchBattleLogSummary_v2") return this.ingestSummary(proxy, config, resp);
    if (actual === "SetGuildSiegeBattleReplayData") return this.ingestReplay(proxy, config, req, resp);
    if (actual === "GetGuildSiegeBattleReplayData") return this.ingestReplayData(proxy, config, req, resp);
    if (
      actual === "GetGuildSiegeBaseDefenseUnitList" ||
      actual === "GetGuildSiegeBaseDefenseUnitListPreset" ||
      actual === "GetGuildSiegeDefenseDeckByWizardId"
    ) return this.ingestDefenseList(proxy, config, req, resp);
    if (actual === "GetGuildSiegeAttackUnitListInBattle") return this.ingestAttackList(proxy, config, req, resp);
    if (actual === "GetGuildSiegeAttackUnitInfoInBattle") return this.ingestAttackUnitInfo(proxy, config, req, resp);
    if (actual === "GetGuildSiegeDefenseDeckListAlly") return this.ingestDefenseAlly(proxy, config, resp);
    if (
      actual === "GetGuildSiegeBattleLog" ||
      actual === "GetGuildSiegeBattleLogByWizardId" ||
      actual === "GetGuildSiegeBattleLogByDeckId"
    ) return this.ingestBattleLog(proxy, config, req, resp);
    if (actual === "GetGuildSiegeMatchLog") return this.ingestMatchLog(proxy, config, resp);
    if (actual === "getGuildSiegeMatchResult" || actual === "GetGuildSiegeMatchResult") {
      return this.ingestMatchResult(proxy, config, resp);
    }
  },

  ingestContext(resp) {
    const ctx = this.ctx;
    for (const guild of this.asArray(resp.guild_list)) {
      const id = this.num(guild.guild_id);
      if (!id) continue;
      if (guild.guild_name) ctx.guildNames.set(id, String(guild.guild_name));
      const rating = this.num(guild.rating_id);
      if (rating) ctx.guildRatings.set(id, rating);
    }
    for (const wizard of this.asArray(resp.wizard_info_list)) {
      const id = this.num(wizard.wizard_id);
      const guildId = this.num(wizard.guild_id);
      if (!id) continue;
      if (wizard.wizard_name) ctx.wizardNames.set(id, String(wizard.wizard_name));
      if (guildId) ctx.wizardGuild.set(id, guildId);
      if (guildId && wizard.guild_name) ctx.guildNames.set(guildId, String(wizard.guild_name));
    }
    const match = resp.match_info;
    if (match) {
      const gid = this.num(match.guild_id);
      const rating = this.num(match.rating_id);
      if (gid && rating) ctx.guildRatings.set(gid, rating);
    }
    const info = this.buildMatchInfo(
      resp.guild_list,
      match && match.match_id,
      match && match.siege_id,
      match && (match.match_start_time || match.start_time),
      match && (match.match_finish_time || match.end_time || match.finish_time),
    );
    if (info) {
      ctx.currentMatch = info;
      if (info.matchId) ctx.matchInfos.set(info.matchId, info);
    }
  },

  ingestStatus(resp) {
    const number = this.num(resp.season_number);
    if (!number) return;
    this.ctx.season = {
      number,
      id: this.num(resp.season_id),
      begin: this.num(resp.season_begin_time),
      end: this.num(resp.season_end_time),
    };
    if (this.ctx.currentMatch) this.ctx.currentMatch.season = number;
  },

  /** 把 guild_info_list / guild_list 整理成三方對局（依分數排序，第 1/2/3 名） */
  buildMatchInfo(guilds, matchId, siegeId, start, end) {
    const list = this.asArray(guilds)
      .map((guild) => ({
        id: this.num(guild.guild_id ?? guild.id),
        name: this.text(guild.guild_name ?? guild.name),
        score: this.num(guild.match_score ?? guild.score),
        pos: this.num(guild.pos_id ?? guild.pos),
        rating: this.num(guild.rating_id ?? guild.rating),
      }))
      .filter((guild) => guild.id || guild.name);
    if (list.length < 2) return null;
    // 完成的對局有時只給 guild_id；用先前封包記下的名稱補上
    for (const guild of list) {
      if (!guild.name && guild.id) guild.name = this.ctx.guildNames.get(guild.id) || "";
    }
    list.sort((a, b) => b.score - a.score || a.pos - b.pos || a.name.localeCompare(b.name));
    const info = {
      matchId: this.num(matchId),
      siegeId: this.num(siegeId),
      guilds: list,
    };
    if (this.ctx.season && this.ctx.season.number) info.season = this.ctx.season.number;
    if (this.num(start)) info.start = this.num(start);
    if (this.num(end)) info.end = this.num(end);
    this.applyMedal(info);
    return info;
  },

  /**
   * 補上賽季獎牌（賽季積分增減）。遊戲只在 getGuildSiegeMatchResult / GetGuildSiegeMatchLog
   * 的 `guildsiege_score_var` 給「自己公會」的數字；`match_score_increment` 是對局內的分數增量，
   * 不是獎牌。看到結算封包後存進 ctx.medals，之後建立 / 上傳對局時自動補上。
   */
  applyMedal(info) {
    if (!info) return info;
    const guildId = this.num(this.ctx.wizardGuild.get(this.ctx.viewerWizardId));
    if (!info.siegeId || !guildId) return info;
    const medal = this.ctx.medals.get(`${info.siegeId}:${guildId}`);
    const mine = info.guilds.find((guild) => guild.id === guildId);
    if (medal != null && mine) {
      mine.increment = medal;
      mine.medal = medal;
    }
    return info;
  },

  /** 賽季紀錄的時間字串是伺服器時間（UTC+9），換算成 Unix 秒。 */
  parseServerTime(value) {
    const raw = this.text(value);
    const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(raw);
    if (!match) return 0;
    const utc = Date.UTC(
      this.num(match[1]),
      this.num(match[2]) - 1,
      this.num(match[3]),
      this.num(match[4]),
      this.num(match[5]),
      this.num(match[6]),
    );
    return Math.floor(utc / 1000) - 9 * 3600;
  },

  matchInfoFromGroup(group) {
    const list = this.asArray(group.guild_info_list);
    if (list.length < 2) return null;
    const first = list[0] || {};
    const info = this.buildMatchInfo(list, first.match_id, first.siege_id);
    if (info) {
      this.ctx.currentMatch = info;
      if (info.matchId) this.ctx.matchInfos.set(info.matchId, info);
    }
    return info;
  },

  ingestRanking(resp) {
    const info = resp.guildsiege_ranking_info;
    if (!info) return;
    const id = this.num(info.guild_id);
    const rating = this.num(info.rating_id);
    if (id && rating) this.ctx.guildRatings.set(id, rating);
  },

  startBattle(proxy, config, resp) {
    const ctx = this.ctx;
    // 順便更新開戰時附帶的公會排名 / 名稱
    for (const guild of this.asArray(resp.guildsiege_world_ranking)) {
      const id = this.num(guild.guild_id);
      if (!id) continue;
      if (guild.guild_name) ctx.guildNames.set(id, String(guild.guild_name));
      const rating = this.num(guild.rating_id);
      if (rating) ctx.guildRatings.set(id, rating);
    }

    const wizardId = this.num(resp.wizard_info?.wizard_id);
    const wizardName = this.text(resp.wizard_info?.wizard_name);
    if (wizardId && wizardName) ctx.wizardNames.set(wizardId, wizardName);

    // 我方清單有些版本是 unit_info 直接陣列，有些是 { unit_info } 包一層，兩種都吃
    const myUnits = this.asArray(resp.guildsiege_my_unit_list).map((row) => row?.unit_info ?? row);
    const counter = myUnits
      .map((unit) => this.num(unit?.unit_master_id))
      .filter((id) => id > 0);
    const oppRows = this.asArray(resp.guildsiege_opp_unit_list);
    const oppUnits = oppRows.map((row) => row?.unit_info ?? row).filter(Boolean);
    const defense = oppUnits
      .map((unit) => this.num(unit.unit_master_id))
      .filter((id) => id > 0);
    if (counter.length !== 3 || defense.length !== 3) return;

    const oppWizardId =
      this.num(oppUnits[0]?.wizard_id) || this.num(oppRows[0]?.unit_info?.wizard_id);
    const guildId = ctx.wizardGuild.get(wizardId) || 0;
    const oppGuildId = ctx.wizardGuild.get(oppWizardId) || 0;
    const battleKey = this.text(resp.battle_key);
    const capturedAt = this.num(resp.tvalue) || Math.floor(Date.now() / 1000);
    const counterBuilds = this.snapshotFromUnits(myUnits, "battle-start", capturedAt);
    const defenseBuilds = this.snapshotFromUnits(oppUnits, "battle-start", capturedAt);
    if (counterBuilds) this.storeBuild(proxy, config, wizardId, counterBuilds);
    if (defenseBuilds) this.storeBuild(proxy, config, oppWizardId, defenseBuilds);
    const battle = {
      battleType: "Siege",
      wizard_id: wizardId,
      wizard_name: wizardName,
      guild_id: guildId,
      guild_name: ctx.guildNames.get(guildId) || "",
      opp_guild_id: oppGuildId,
      opp_guild_name: ctx.guildNames.get(oppGuildId) || "",
      opp_wizard_id: oppWizardId,
      opp_wizard_name: ctx.wizardNames.get(oppWizardId) || "",
      battleKey,
      battleStartTime: capturedAt,
      battleDateTime: 0,
      win_lose: 0,
      battleRank: ctx.guildRatings.get(guildId) || 0,
      defense: { units: defense },
      counter: { units: counter },
      ...(counterBuilds ? { counter_builds: counterBuilds } : {}),
      ...(defenseBuilds ? { defense_builds: defenseBuilds } : {}),
      ...(this.ctx.currentMatch ? { match: this.ctx.currentMatch } : {}),
      resolved: false,
    };
    ctx.pending.push(battle);
    this.log(proxy, "debug", `據點戰開始：${wizardName || wizardId}（${counter.join("/")} vs ${defense.join("/")}）`);
  },

  finishBattle(proxy, config, req, resp) {
    const ctx = this.ctx;
    const key = this.text(req.battle_key || resp.battle_key);
    const wizardId = this.num(req.wizard_id || resp.wizard_id);
    if (!key) return;
    const battle = [...ctx.pending]
      .reverse()
      .find((item) => !item.resolved && item.battleKey === key && (!wizardId || item.wizard_id === wizardId));
    if (!battle) return;
    battle.win_lose = this.num(req.win_lose ?? resp.win_lose) === 1 ? 1 : 0;
    battle.battleDateTime = this.num(resp.tvalue) || battle.battleStartTime || Math.floor(Date.now() / 1000);
    battle.resolved = true;
    this.send(proxy, config, battle);
  },

  ingestSummary(proxy, config, resp) {
    this.ingestContext(resp);
    const ctx = this.ctx;
    for (const row of this.asArray(resp.wizard_battle_log_list)) {
      if (this.num(row.log_type) !== 1) continue; // 1 = 自己進攻
      const wizardId = this.num(row.wizard_id);
      const time = this.num(row.log_timestamp);
      if (!wizardId || !time) continue;
      const candidates = ctx.pending
        .filter((item) => !item.resolved && item.wizard_id === wizardId && (!item.battleStartTime || item.battleStartTime <= time + 5))
        .sort((a, b) => b.battleStartTime - a.battleStartTime);
      const battle = candidates[0];
      if (!battle) continue;
      battle.win_lose = this.num(row.win_lose) === 1 ? 1 : 0;
      battle.battleDateTime = time;
      battle.opp_wizard_id = this.num(row.opp_wizard_id) || battle.opp_wizard_id;
      battle.opp_guild_id = this.num(row.opp_guild_id) || battle.opp_guild_id;
      battle.opp_wizard_name = ctx.wizardNames.get(battle.opp_wizard_id) || battle.opp_wizard_name;
      battle.opp_guild_name = ctx.guildNames.get(battle.opp_guild_id) || battle.opp_guild_name;
      battle.resolved = true;
      this.send(proxy, config, battle);
    }
    // 摘要 response 的 group.guild_info_list 也有三方分數，順便更新對局
    this.sendMatches(proxy, config, resp);
  },

  ingestReplay(proxy, config, req, resp) {
    const info = req.battle_info;
    if (!info) return;
    if (this.num(info.guild_id) !== this.num(info.opp_guild_id)) return;
    const counter = this.asArray(info.unit_list?.[0]).map((id) => this.num(id)).filter((id) => id > 0);
    const defense = this.asArray(info.opp_unit_list?.[0]).map((id) => this.num(id)).filter((id) => id > 0);
    if (counter.length !== 3 || defense.length !== 3) return;
    const ctx = this.ctx;
    const wizardId = this.num(info.wizard_id);
    const oppWizardId = this.num(info.opp_wizard_id);
    const guildId = this.num(info.guild_id);
    this.send(proxy, config, {
      battleType: "SiegeTest",
      wizard_id: wizardId,
      wizard_name: this.text(info.wizard_name) || ctx.wizardNames.get(wizardId) || "",
      guild_id: guildId,
      guild_name: this.text(info.guild_name) || ctx.guildNames.get(guildId) || "",
      opp_guild_id: this.num(info.opp_guild_id),
      opp_guild_name: this.text(info.opp_guild_name) || ctx.guildNames.get(this.num(info.opp_guild_id)) || "",
      opp_wizard_id: oppWizardId,
      opp_wizard_name: this.text(info.opp_wizard_name) || ctx.wizardNames.get(oppWizardId) || "",
      battleKey: this.text(req.battle_key),
      battleStartTime: this.num(resp.tvalue) || Math.floor(Date.now() / 1000),
      battleDateTime: this.num(resp.tvalue) || Math.floor(Date.now() / 1000),
      win_lose: this.num(info.result_list?.[0]) === 1 ? 1 : 0,
      battleRank: ctx.guildRatings.get(guildId) || 0,
      defense: { units: defense },
      counter: { units: counter },
    });
  },

  /**
   * 遊戲內「據點防守」頁：記住每個防守隊。
   * 實際客戶端會送 GetGuildSiegeDefenseDeckByWizardId（不是 BaseDefenseUnitList），
   * 這個回應用 defense_assign_list 告訴我們每個 deck 放在哪個 base。
   */
  ingestDefenseList(proxy, config, req, resp) {
    const ctx = this.ctx;
    const requestBaseId = this.num(req.base_number);
    const deckStatus = this.asArray(resp.defense_deck_status_list);
    const baseByDeck = new Map();
    for (const row of this.asArray(resp.defense_assign_list)) {
      const deckId = this.num(row.deck_id);
      const baseId = this.num(row.base_number);
      if (deckId && baseId) baseByDeck.set(deckId, baseId);
    }
    for (const wizard of this.asArray(resp.wizard_info_list)) {
      const id = this.num(wizard.wizard_id);
      const guildId = this.num(wizard.guild_id);
      if (!id) continue;
      if (wizard.wizard_name) ctx.wizardNames.set(id, String(wizard.wizard_name));
      if (guildId) ctx.wizardGuild.set(id, guildId);
    }
    for (const deck of this.asArray(resp.defense_deck_list)) {
      const deckId = this.num(deck.deck_id);
      const wizardId = this.num(deck.wizard_id);
      if (!deckId || !wizardId) continue;
      const baseId = baseByDeck.get(deckId) || requestBaseId;
      const units = this.asArray(resp.defense_unit_list)
        .filter((unit) => this.num(unit.deck_id) === deckId && unit.unit_info)
        .map((unit) => ({
          pos: this.num(unit.pos_id),
          unique: this.num(unit.unit_info.unit_id),
          master: this.num(unit.unit_info.unit_master_id),
        }))
        .filter((unit) => unit.master > 0)
        .sort((a, b) => a.pos - b.pos);
      if (units.length !== 3) continue;
      const status = deckStatus.find((row) => this.num(row.deck_id) === deckId);
      const attackWizardId = this.num(status?.attack_wizard_id);
      const battleStartTime = this.num(status?.battle_start_time);
      const key = `${deckId}:${wizardId}:${units.map((unit) => unit.unique).join("-")}`;
      if (ctx.observerDefenses.some((row) => row.key === key)) continue;
      ctx.observerDefenses.push({
        key,
        baseId,
        deckId,
        wizardId,
        units: units.map((unit) => unit.master),
        unique: units.map((unit) => unit.unique),
        attackWizardId,
        battleStartTime,
      });
    }
  },

  /** 遊戲內「攻擊隊伍」頁：記住某個 base / deck 的進攻隊 */
  ingestAttackList(proxy, config, req, resp) {
    const ctx = this.ctx;
    const baseId = this.num(req.base_number);
    const deckId = this.num(req.deck_id);
    const wizardInfo = this.asArray(resp.wizard_info_list);
    for (const deck of this.asArray(resp.guildsiege_attack_unit_list)) {
      const attackWizardId = this.num(deck.wizard_id);
      if (!attackWizardId) continue;
      const units = this.asArray(deck.unit_list)
        .map((unit) => ({
          pos: this.num(unit.pos_id),
          unique: this.num(unit.unit_id),
          master: this.num(unit.unit_master_id),
        }))
        .filter((unit) => unit.master > 0)
        .sort((a, b) => a.pos - b.pos);
      if (units.length !== 3) continue;
      const info = wizardInfo.find((row) => this.num(row.wizard_id) === attackWizardId) || wizardInfo[0];
      const attackWizardName = this.text(info?.wizard_name) || ctx.wizardNames.get(attackWizardId) || "";
      const key = `${deckId}:${attackWizardId}:${units.map((unit) => unit.unique).join("-")}`;
      if (ctx.observerAttacks.some((row) => row.key === key)) continue;
      ctx.observerAttacks.push({
        key,
        baseId,
        deckId,
        attackWizardId,
        attackWizardName,
        units: units.map((unit) => unit.master),
        unique: units.map((unit) => unit.unique),
        battleStartTime: this.num(resp.tvalue),
      });
    }
  },

  /**
   * 遊戲內「據點戰紀錄」：優先直接使用 view_battle_deck_info 的雙方隊伍。
   * 這是實際客戶端唯一穩定會送的據點戰紀錄封包（log_type 1 = 我方進攻、
   * log_type 2 = 我方防守），舊的觀察名單配對只在沒有 view 資料時當後備。
   */
  ingestBattleLog(proxy, config, req, resp) {
    const ctx = this.ctx;
    const logType = this.num(resp.log_type ?? req.log_type);
    const viewerGuildId = ctx.wizardGuild.get(ctx.viewerWizardId) || 0;
    const found = [];

    for (const rawGroup of this.asArray(resp.log_list)) {
      const group = rawGroup || {};
      for (const guild of this.asArray(group.guild_info_list)) {
        const id = this.num(guild.guild_id);
        if (!id) continue;
        if (guild.guild_name) ctx.guildNames.set(id, String(guild.guild_name));
        const rating = this.num(guild.rating_id);
        if (rating) ctx.guildRatings.set(id, rating);
      }
      const matchInfo = this.matchInfoFromGroup(group);

      for (const row of this.asArray(group.battle_log_list)) {
        const timestamp = this.num(row.log_timestamp);
        if (!timestamp) continue;
        const baseNumber = this.num(row.base_number);
        // log_type 1：wizard_id = 進攻方；log_type 2：wizard_id = 防守方
        const defenseSideIsRow = logType === 2;
        const attackWizardId = this.num(defenseSideIsRow ? row.opp_wizard_id : row.wizard_id);
        const defenseWizardId = this.num(defenseSideIsRow ? row.wizard_id : row.opp_wizard_id);
        const attackGuildId = this.num(defenseSideIsRow ? row.opp_guild_id : row.guild_id);
        const defenseGuildId = this.num(defenseSideIsRow ? row.guild_id : row.opp_guild_id);
        const attackWizardName = this.text(defenseSideIsRow ? row.opp_wizard_name : row.wizard_name);
        const defenseWizardName = this.text(defenseSideIsRow ? row.wizard_name : row.opp_wizard_name);
        const attackGuildName = this.text(defenseSideIsRow ? row.opp_guild_name : row.guild_name);
        const defenseGuildName = this.text(defenseSideIsRow ? row.guild_name : row.opp_guild_name);

        const viewUnits = this.viewDeckUnits(row);
        const view = this.viewDecks(row);
        let defenseUnits = view ? view.defense : [];
        let counterUnits = view ? view.counter : [];
        let observerDefense = null;
        let observerAttack = null;
        // 若戰鬥紀錄的 view_battle_deck_info 有帶符文／神器（含隊友的進攻隊），直接拍成快照
        let counterBuilds = null;
        let defenseBuilds = null;
        if (viewUnits) {
          const counterRaw = viewUnits.counter.filter((unit) => unit && typeof unit === "object");
          const defenseRaw = viewUnits.defense.filter((unit) => unit && typeof unit === "object");
          if (counterRaw.length >= 3) counterBuilds = this.snapshotFromUnits(counterRaw, "attack-view", timestamp);
          if (defenseRaw.length >= 3) defenseBuilds = this.snapshotFromUnits(defenseRaw, "defense-view", timestamp);
        }

        if (defenseUnits.length !== 3 || (counterUnits.length < 1 && !defenseSideIsRow)) {
          // 後備：舊客戶端沒有 view_battle_deck_info，只能用看過的防守 / 進攻隊伍配對
          observerDefense = ctx.observerDefenses.find((item) =>
            item.baseId === baseNumber &&
            item.wizardId === defenseWizardId
          );
          if (!observerDefense) continue;
          observerAttack = ctx.observerAttacks.find((item) =>
            item.attackWizardId === attackWizardId &&
            item.deckId === observerDefense.deckId &&
            (!observerDefense.battleStartTime || item.battleStartTime > observerDefense.battleStartTime) &&
            (!item.battleStartTime || item.battleStartTime < timestamp)
          );
          if (!observerAttack) continue;
          defenseUnits = observerDefense.units;
          counterUnits = observerAttack.units;
        }

        found.push({
          battleType: defenseSideIsRow ? "SiegeObserver" : "Siege",
          wizard_id: attackWizardId,
          wizard_name: attackWizardName || ctx.wizardNames.get(attackWizardId) || "",
          guild_id: attackGuildId,
          guild_name: attackGuildName || ctx.guildNames.get(attackGuildId) || "",
          opp_guild_id: defenseGuildId,
          opp_guild_name: defenseGuildName || ctx.guildNames.get(defenseGuildId) || "",
          opp_wizard_id: defenseWizardId,
          opp_wizard_name: defenseWizardName || ctx.wizardNames.get(defenseWizardId) || "",
          battleKey: [
            this.num(row.siege_id),
            this.num(row.match_id),
            this.num(row.log_id) || timestamp,
            baseNumber,
          ].join(":"),
          battleStartTime: timestamp,
          battleDateTime: timestamp,
          win_lose: this.num(row.win_lose) === 1 ? 1 : 0,
          battleRank: ctx.guildRatings.get(attackGuildId) || ctx.guildRatings.get(viewerGuildId) || 0,
          defense: { units: defenseUnits },
          counter: { units: counterUnits },
          ...(counterBuilds ? { counter_builds: counterBuilds } : {}),
          ...(defenseBuilds ? { defense_builds: defenseBuilds } : {}),
          ...(matchInfo ? { match: matchInfo } : {}),
        });
        if (counterBuilds) this.storeBuild(proxy, config, attackWizardId, counterBuilds);
        if (defenseBuilds) this.storeBuild(proxy, config, defenseWizardId, defenseBuilds);

        // 同一場只配對一次；進攻方勝利代表這個防守隊已被攻破
        if (observerAttack) {
          const attackIndex = ctx.observerAttacks.indexOf(observerAttack);
          if (attackIndex >= 0) ctx.observerAttacks.splice(attackIndex, 1);
        }
        if (observerDefense && this.num(row.win_lose) === 1) {
          const defenseIndex = ctx.observerDefenses.indexOf(observerDefense);
          if (defenseIndex >= 0) ctx.observerDefenses.splice(defenseIndex, 1);
        }
      }
    }

    if (found.length) this.sendMany(proxy, config, found);
  },

  /**
   * 賽季紀錄（GetGuildSiegeMatchLog）：每一筆已完成的對局都有三方公會、match_id，
   * 以及「我方」的 guildsiege_score_var（真正的賽季獎牌增減）與 siege_score_prev / curr。
   * 這是獎牌數字的正確來源，收到就立刻上傳（不吃摘要的 60 秒節流）。
   */
  ingestMatchLog(proxy, config, resp) {
    const ctx = this.ctx;
    const infos = [];
    for (const entry of this.asArray(resp.guildsiege_match_log_list)) {
      if (!entry || typeof entry !== "object") continue;
      const matchId = this.num(entry.match_id);
      const siegeId = this.num(entry.siege_id);
      if (!matchId && !siegeId) continue;
      const guildId = this.num(entry.guild_id);
      const medal = entry.siege_score_var;
      if (guildId && medal != null) ctx.medals.set(`${siegeId}:${guildId}`, this.num(medal));
      if (guildId && ctx.viewerWizardId && !ctx.wizardGuild.get(ctx.viewerWizardId)) {
        // 這份紀錄是「自己的」賽季紀錄，所以 entry.guild_id 就是自己的公會
        ctx.wizardGuild.set(ctx.viewerWizardId, guildId);
      }
      for (const guild of this.asArray(entry.guild_info)) {
        const id = this.num(guild.guild_id ?? guild.id);
        if (id && guild.guild_name) ctx.guildNames.set(id, String(guild.guild_name));
      }
      const known = matchId ? ctx.matchInfos.get(matchId) : null;
      const info = this.buildMatchInfo(
        entry.guild_info,
        matchId,
        siegeId,
        known?.start || this.parseServerTime(entry.match_start),
        known?.end || this.parseServerTime(entry.match_finish),
      );
      if (!info) continue;
      if (guildId) {
        info.myGuildId = guildId;
        const mine = info.guilds.find((guild) => guild.id === guildId);
        if (mine) {
          info.myGuildName = mine.name;
          if (medal != null) {
            mine.increment = this.num(medal);
            mine.medal = this.num(medal);
          }
        }
      }
      if (matchId) ctx.matchInfos.set(matchId, info);
      infos.push(info);
    }
    if (infos.length) this.uploadMatchInfos(proxy, config, infos, true);
  },

  /**
   * 對局結算畫面（getGuildSiegeMatchResult）：剛打完一場，直接記下我方的賽季獎牌，
   * 順便補上目前對局摘要（不必等下次打開賽季紀錄）。
   */
  ingestMatchResult(proxy, config, resp) {
    const ctx = this.ctx;
    const result = resp.guildsiege_match_result || resp;
    const siegeId = this.num(result.siege_id);
    const medal = result.guildsiege_score_var;
    const guildId = this.num(ctx.wizardGuild.get(ctx.viewerWizardId));
    if (!siegeId || !guildId || medal == null) return;
    ctx.medals.set(`${siegeId}:${guildId}`, this.num(medal));
    const info = [...ctx.matchInfos.values()].find((item) => item.siegeId === siegeId);
    if (!info) return;
    this.applyMedal(info);
    this.uploadMatchInfos(proxy, config, [info], true);
  },

  /**
   * 從 GetGuildSiegeMatchupInfo / GetGuildSiegeMatchupInfoForFinished 的回應
   * 找出所有對局（三方公會、分數、獎牌、開始 / 結束時間）。
   * 不同客戶端會放在 match_info + guild_list，或 matchup_list / match_list 陣列，
   * 甚至直接是戰報摘要的 group.guild_info_list，這裡都掃一遍。
   */
  collectMatchInfos(resp) {
    const out = [];
    const seen = new Set();
    const add = (match, guilds) => {
      const source = match || {};
      const first = this.asArray(guilds)[0] || {};
      const info = this.buildMatchInfo(
        guilds,
        source.match_id ?? source.matchId ?? first.match_id,
        source.siege_id ?? source.siegeId ?? first.siege_id,
        source.match_start_time ?? source.start_time ?? source.start,
        source.match_finish_time ?? source.finish_time ?? source.end_time ?? source.end,
      );
      if (!info) return;
      // 沒有 match_id 的來源（例如公會排名清單）容易誤判；至少要 match_id 或明確的開始 / 結束時間
      if (!info.matchId && !(info.start && info.end)) return;
      const key = info.matchId
        ? `m:${info.matchId}`
        : `s:${info.siegeId}:${info.guilds.map((guild) => guild.id).sort().join("-")}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(info);
    };
    /** 看起來像「三方公會」的陣列：每筆都有 guild_id，或有 id + 分數 / 名稱 / 牌位 */
    const looksLikeGuilds = (list) => {
      if (!Array.isArray(list) || list.length < 2 || list.length > 4) return false;
      let hits = 0;
      for (const item of list) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        const byId = this.num(item.guild_id) > 0;
        const byFields =
          this.num(item.id) > 0 &&
          (item.match_score != null || item.guild_name != null || item.rating_id != null || item.pos_id != null || item.match_id != null);
        if (byId || byFields) hits += 1;
      }
      return hits >= 2;
    };
    const guildsOf = (node) => {
      if (!node || typeof node !== "object" || Array.isArray(node)) return null;
      for (const key of ["guild_info_list", "guild_list", "guilds", "guild_info"]) {
        const list = this.asArray(node[key]);
        if (looksLikeGuilds(list)) return list;
      }
      // 其他版本可能用別的名字；掃一輪這個節點的陣列欄位
      for (const [key, value] of Object.entries(node)) {
        if (key === "member_info_list" || key === "wizard_info_list" || key === "defense_deck_list") continue;
        if (Array.isArray(value) && looksLikeGuilds(value)) return value;
      }
      return null;
    };

    // 1) 最外層：目前對局（match_info + guild_list）
    if (resp.match_info && guildsOf(resp)) add(resp.match_info, guildsOf(resp));
    // 「賽季記錄」完成對局：常見的陣列欄位
    for (const key of [
      "matchup_list", "matchup_info_list", "match_info_list", "finished_matchup_list",
      "match_list", "guildsiege_matchup_list", "matchup_info", "match_info",
    ]) {
      for (const item of this.asArray(resp[key])) {
        if (!item || typeof item !== "object") continue;
        const guilds = guildsOf(item);
        if (!guilds) continue;
        add(item.match_info || item.matchInfo || item, guilds);
      }
    }
    // 2) 深層掃描：任何帶 guild_info_list 的 group（戰報摘要 / 其他版本）
    const walk = (node, depth) => {
      if (!node || typeof node !== "object" || depth > 6) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }
      const guilds = guildsOf(node);
      if (guilds) add(node.match_info || node.match || node, guilds);
      for (const [key, child] of Object.entries(node)) {
        if (key === "guild_info_list" || key === "guild_list" || key === "guilds") continue;
        if (child && typeof child === "object") walk(child, depth + 1);
      }
    };
    walk(resp, 0);
    return out;
  },

  /**
   * 上傳對局摘要，讓「還沒有戰報」的對局也能出現在列表。
   * 進行中的對局分數會變，同一場 60 秒內只送一次（失敗會允許重試）。
   */
  sendMatches(proxy, config, resp, verbose) {
    const infos = this.collectMatchInfos(resp);

    // 不同客戶端欄位可能再變；解析不到時留下欄位清單，方便回報後補規則
    if (verbose && infos.length === 0) {
      const keys = Object.keys(resp && typeof resp === "object" ? resp : {}).slice(0, 24).join(", ");
      this.log(proxy, "debug", `賽季記錄回應找不到三方公會（欄位：${keys || "—"}）`);
      return;
    }
    this.uploadMatchInfos(proxy, config, infos);
  },

  /**
   * 上傳對局摘要。`force` 用在賽季紀錄：獎牌只有結算封包才有，
   * 不能因為同一場摘要剛送過就被 60 秒節流丟掉。
   */
  uploadMatchInfos(proxy, config, infos, force) {
    const opts = this.cfg(config);
    const site = this.text(opts.siteURL).replace(/\/+$/, "");
    const token = this.text(opts.token);
    if (!site || !token || !infos || infos.length === 0) return;

    const ctx = this.ctx;
    const fallbackGuildId = this.num(ctx.wizardGuild.get(ctx.viewerWizardId));
    const fallbackGuildName = ctx.guildNames.get(fallbackGuildId) || "";
    const now = Math.floor(Date.now() / 1000);
    const fresh = [];

    for (const info of infos) {
      const key = info.matchId
        ? `m:${info.matchId}`
        : `s:${info.siegeId}:${info.guilds.map((guild) => guild.id).sort().join("-")}`;
      const sentAt = this.num(ctx.matchUploads.get(key));
      if (!force && sentAt && now - sentAt < 60) continue;
      ctx.matchUploads.set(key, now);
      const myGuildId = this.num(info.myGuildId) || fallbackGuildId;
      const myGuildName = this.text(info.myGuildName) || fallbackGuildName || ctx.guildNames.get(myGuildId) || "";
      fresh.push({
        key,
        match: {
          matchId: info.matchId,
          siegeId: info.siegeId,
          season: info.season,
          start: info.start,
          end: info.end,
          guilds: info.guilds,
          myGuildId,
          myGuildName,
        },
      });
    }
    if (fresh.length === 0) return;

    this.post(`${site}/api/siege/matches`, token, { matches: fresh.map((item) => item.match) }, (err, status, text) => {
      if (err) {
        for (const item of fresh) ctx.matchUploads.delete(item.key);
        this.log(proxy, "debug", `對局摘要上傳失敗：${err.message || err}`);
        return;
      }
      if (status >= 200 && status < 300) {
        this.log(proxy, "success", `已上傳 ${fresh.length} 場對局摘要`);
      } else {
        for (const item of fresh) ctx.matchUploads.delete(item.key);
        this.log(proxy, "debug", `對局摘要上傳失敗：HTTP ${status} ${text || ""}`.trim());
      }
    });
  },

  battleKeyOf(battle) {
    return [
      battle.battleType,
      battle.wizard_id,
      battle.battleKey || battle.battleDateTime,
      battle.counter?.units?.join("-"),
      battle.defense?.units?.join("-"),
    ].join("|");
  },

  send(proxy, config, battle) {
    if (battle) this.sendMany(proxy, config, [battle]);
  },

  /** 一次把同一份戰報裡的多場紀錄批次上傳，避免一次開戰報就打出幾十個請求 */
  sendMany(proxy, config, battles) {
    const opts = this.cfg(config);
    const site = this.text(opts.siteURL).replace(/\/+$/, "");
    const token = this.text(opts.token);
    const fresh = [];

    for (const battle of battles) {
      if (!battle) continue;
      const key = this.battleKeyOf(battle);
      if (this.ctx.seen.has(key)) continue;
      if (opts.snapshotBuilds === false) {
        delete battle.counter_builds;
        delete battle.defense_builds;
      } else {
        // 先找遊戲封包看到 / 戰鬥開始時的符礦；自己的紀錄最後才用本機存檔推測
        this.attachBuilds(proxy, config, battle);
      }
      this.rememberBattle(battle);
      if (opts.saveToFile) this.writeFile(proxy, config, battle);
      fresh.push({ key, battle });
    }
    if (fresh.length === 0) return;

    if (!site || !token) {
      if (!this.ctx.warned) {
        this.ctx.warned = true;
        this.log(proxy, "warning", "尚未設定 SW Tick Lab 網址或上傳金鑰，據點戰紀錄只會留在本機。");
      }
      return;
    }

    const bodyOf = (items) => ({
      battles: items.map(({ battle }) => ({
        command: "3MDCBattleLog",
        ...battle,
        win_lose: battle.win_lose ? 1 : 0,
      })),
    });

    // 伺服器一次最多 500 場；多了符礦快照後資料量也會變大，依筆數與 JSON 大小切批
    const chunks = [];
    let current = [];
    for (const item of fresh) {
      const test = [...current, item];
      if (
        current.length > 0 &&
        (current.length >= 400 || Buffer.byteLength(JSON.stringify(bodyOf(test))) > 1_200_000)
      ) {
        chunks.push(current);
        current = [item];
      } else {
        current = test;
      }
    }
    if (current.length > 0) chunks.push(current);

    for (const chunk of chunks) {
      this.post(`${site}/api/siege/battles`, token, bodyOf(chunk), (err, status, body) => {
        if (err) {
          this.log(proxy, "error", `上傳失敗：${err.message || err}`);
          return;
        }
        if (status >= 200 && status < 300) {
          // 只有成功才記住，這樣稍後補上金鑰或暫時斷線時還能重試
          for (const item of chunk) this.ctx.seen.add(item.key);
          this.log(proxy, "success", `已上傳 ${chunk.length} 場據點戰紀錄`);
        } else {
          this.log(proxy, "error", `上傳失敗：HTTP ${status} ${body || ""}`.trim());
        }
      });
    }
  },

  post(url, token, body, callback) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      callback(err);
      return;
    }
    const lib = parsed.protocol === "http:" ? http : https;
    const data = Buffer.from(JSON.stringify(body));
    const req = lib.request(
      {
        method: "POST",
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || undefined,
        path: parsed.pathname + parsed.search,
        headers: {
          "content-type": "application/json",
          "content-length": data.length,
          authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => {
          if (text.length < 2000) text += chunk.toString();
        });
        res.on("end", () => callback(null, res.statusCode || 0, text));
      },
    );
    req.on("error", callback);
    req.setTimeout(15000, () => req.destroy(new Error("連線逾時")));
    req.write(data);
    req.end();
  },

  writeFile(proxy, config, battle) {
    try {
      const filesPath = config?.Config?.App?.filesPath || "";
      if (!filesPath) return;
      const filename = `3MDC-${battle.battleType}-${battle.battleDateTime || Date.now()}-${Date.now()}.json`;
      fs.writeFileSync(path.join(filesPath, filename), JSON.stringify(battle, null, 2), "utf8");
      this.log(proxy, "success", `已儲存 ${filename}`);
    } catch (err) {
      this.log(proxy, "error", `儲存檔案失敗：${err.message || err}`);
    }
  },
};
