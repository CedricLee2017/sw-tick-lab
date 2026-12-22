/** 公會 → 據點戰：自動上傳 / 手動匯入據點戰進攻紀錄 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  Copy,
  Download,
  KeyRound,
  Layers,
  RefreshCw,
  Search,
  Swords,
  Trash2,
  Upload,
} from "lucide-react";
import { MONSTER_MAP, useStore } from "../store";
import { api, ApiError, type ApiSiegeToken } from "../lib/api";
import { useAuth } from "../lib/auth";
import {
  mergeSiegeBattles,
  siegeRankLabel,
  type SiegeBattle,
  type SiegeBuildSnapshot,
  type SiegeBuildUnit,
  type SiegeMatchSummary,
} from "../lib/siegeBattleCore";
import {
  clearLocalSiegeBattles,
  loadLocalSiegeBattles,
  parseSiegeJson,
  readSiegeLogFile,
  saveLocalSiegeBattles,
} from "../lib/siegeBattles";
import {
  buildSiegeMatches,
  normalizeGuildName,
  siegeFilterBattles,
  siegeMatchLive,
  siegeMemberOptions,
  siegeMonsterIds,
  siegeOpponentLabel,
  siegeSeasonLabel,
  siegeSideOf,
  siegeWinOf,
} from "../lib/siegeMatches";
import { Modal, MonsterIcon } from "./ui";
import { SiegeBuildModal } from "./SiegeBuildModal";

const PAGE_SIZE = 60;
/** 對局詳情一次先顯示的紀錄數；一場對局可能有上千筆成員戰報 */
const MATCH_PAGE = 200;

/** 獎牌數顯示：+13 / -5 / 0 */
function medalText(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function monsterName(id: number): string {
  return MONSTER_MAP.get(id)?.name ?? `#${id}`;
}

/** 對局詳情的魔靈篩選選項（名稱 / 圖示對應交給前端）。 */
function monsterOptionsOf(battles: SiegeBattle[]): Array<{ value: string; label: string }> {
  return siegeMonsterIds(battles)
    .map((id) => ({ value: String(id), label: monsterName(id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function teamKey(ids: number[]): string {
  return [...ids].sort((a, b) => a - b).join("-");
}

function dateText(time: number): string {
  if (!time) return "—";
  return new Date(time * 1000).toLocaleString("zh-TW", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function winRate(wins: number, battles: number): number {
  return battles > 0 ? Math.round((wins / battles) * 1000) / 10 : 0;
}

interface TeamStat {
  key: string;
  team: number[];
  battles: number;
  wins: number;
  losses: number;
  wr: number;
  lastTime: number;
}

function groupTeams(battles: SiegeBattle[], side: "defense" | "counter"): TeamStat[] {
  const map = new Map<string, TeamStat>();
  for (const battle of battles) {
    const team = battle[side];
    // 防守紀錄通常沒有對手進攻隊（遊戲不送），跳過空隊伍避免統計出現空白列
    if (team.length === 0) continue;
    const key = teamKey(team);
    let stat = map.get(key);
    if (!stat) {
      stat = { key, team: [...team].sort((a, b) => a - b), battles: 0, wins: 0, losses: 0, wr: 0, lastTime: 0 };
      map.set(key, stat);
    }
    stat.battles++;
    if (battle.win) stat.wins++;
    stat.losses = stat.battles - stat.wins;
    stat.wr = winRate(stat.wins, stat.battles);
    stat.lastTime = Math.max(stat.lastTime, battle.time || 0);
  }
  return [...map.values()].sort((a, b) => b.battles - a.battles || b.wr - a.wr || b.lastTime - a.lastTime);
}

function TeamIcons({ ids, size = 28 }: { ids: number[]; size?: number }) {
  return (
    <span className="siege-team-icons">
      {ids.map((id) => (
        <span key={id} title={monsterName(id)}>
          <MonsterIcon id={id} size={size} />
        </span>
      ))}
    </span>
  );
}

function TeamStatCard({
  title,
  rows,
  tone,
  empty,
}: {
  title: string;
  rows: TeamStat[];
  tone: "good" | "bad";
  empty: string;
}) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">{title}</div>
          <div className="card-sub">依場次排序；勝率以這份紀錄的進攻方角度計算。</div>
        </div>
      </div>
      <div className="card-pad col" style={{ gap: 6 }}>
        {rows.length === 0 ? (
          <div className="empty tiny">{empty}</div>
        ) : (
          rows.slice(0, 12).map((row, index) => (
            <div key={row.key} className="siege-team-row">
              <span className="siege-team-rank">{index + 1}</span>
              <TeamIcons ids={row.team} size={26} />
              <span className="siege-team-record">
                <b style={{ color: tone === "good" ? "var(--green)" : "var(--gold)" }}>{row.wr}%</b>
                <span className="tiny dim">
                  {row.wins}W / {row.losses}L · {row.battles} 場
                </span>
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function BattleTable({
  rows,
  onDetail,
  myGuild,
}: {
  rows: SiegeBattle[];
  onDetail: (battle: SiegeBattle) => void;
  myGuild: string;
}) {
  return (
    <div className="table-scroll">
      <table className="table siege-battle-table">
        <thead>
          <tr>
            <th>時間 / 賽季</th>
            <th>結果</th>
            <th>進攻</th>
            <th>對手</th>
            <th>防守隊</th>
            <th>進攻隊</th>
            <th>類型 / 牌位</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((battle) => {
            const side = myGuild ? siegeSideOf(battle, myGuild) : "unknown";
            const win = siegeWinOf(battle, myGuild);
            const resultText =
              side === "defense"
                ? win
                  ? "防守勝利"
                  : "防守失敗"
                : side === "offense"
                  ? win
                    ? "進攻勝利"
                    : "進攻失敗"
                  : win
                    ? "勝利"
                    : "失敗";
            return (
            <tr key={battle.uid}>
              <td className="tiny dim mono">
                <div>{dateText(battle.time)}</div>
                <div style={{ color: "var(--gold)" }}>{siegeSeasonLabel(battle.time)}</div>
              </td>
              <td>
                <span className={`chip ${win ? "green" : "red"}`}>{resultText}</span>
              </td>
              <td>
                <b>{battle.wizardName || `#${battle.wizardId}`}</b>
                <div className="tiny dim">
                  {battle.guildName || "—"}
                  {battle.counterBuilds || battle.defenseBuilds ? " · 有符礦快照" : ""}
                </div>
              </td>
              <td>
                <b>{battle.oppWizardName || "—"}</b>
                <div className="tiny dim">{battle.oppGuildName || "—"}</div>
              </td>
              <td><TeamIcons ids={battle.defense} size={26} /></td>
              <td>
                {battle.counter.length > 0 ? (
                  <TeamIcons ids={battle.counter} size={26} />
                ) : (
                  <span className="tiny dim">未知</span>
                )}
              </td>
              <td className="tiny">
                <div>{battle.battleType}</div>
                <div className="dim">{siegeRankLabel(battle.rank)}</div>
              </td>
              <td>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => onDetail(battle)}>
                  詳情
                </button>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SiegeBattlesPanel() {
  const account = useStore((s) => s.account);
  const notify = useStore((s) => s.notify);
  const user = useAuth((s) => s.user);

  const [scope, setScope] = useState<"mine" | "guild">("mine");
  const [remote, setRemote] = useState<SiegeBattle[]>([]);
  const [matchSummaries, setMatchSummaries] = useState<SiegeMatchSummary[]>([]);
  const [local, setLocal] = useState<SiegeBattle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ name: string; pct: number; found: number } | null>(null);
  const [drag, setDrag] = useState(false);

  const [token, setToken] = useState<ApiSiegeToken | null>(null);
  const [freshToken, setFreshToken] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [copied, setCopied] = useState("");

  const [q, setQ] = useState("");
  const [result, setResult] = useState<"all" | "win" | "loss">("all");
  const [type, setType] = useState("all");
  const [guild, setGuild] = useState("all");
  /** 列表檢視的成員／魔靈篩選（進行中或已結束的據點戰紀錄都適用） */
  const [listMember, setListMember] = useState("all");
  const [listOppMember, setListOppMember] = useState("all");
  const [listMonster, setListMonster] = useState("all");
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<SiegeBattle | null>(null);
  const [buildView, setBuildView] = useState<{
    entry: SiegeBuildUnit;
    snapshot: SiegeBuildSnapshot;
    wizardName: string;
  } | null>(null);

  const [view, setView] = useState<"matches" | "list">("matches");
  const [selectedMatch, setSelectedMatch] = useState<string | null>(null);
  const [matchSide, setMatchSide] = useState<"all" | "offense" | "defense">("all");
  const [matchMember, setMatchMember] = useState("all");
  const [matchOppMember, setMatchOppMember] = useState("all");
  const [matchMonster, setMatchMonster] = useState("all");
  const [matchShow, setMatchShow] = useState(MATCH_PAGE);

  const inputRef = useRef<HTMLInputElement>(null);

  const fetchRemote = useCallback(async () => {
    if (!user) {
      setRemote([]);
      setMatchSummaries([]);
      return;
    }
    setLoading(true);
    setError(null);
    const guildName = scope === "guild" ? account?.guild ?? "" : "";
    try {
      // 一場對局可能有上千筆成員戰報；分批抓完，才不會只顯示最近 500 筆
      const battles: SiegeBattle[] = [];
      const pageSize = 1000;
      for (let offset = 0; offset < 50000; offset += pageSize) {
        const page = await api.siegeBattles(scope, guildName, pageSize, offset);
        battles.push(...page.battles);
        if (!page.hasMore || page.battles.length < pageSize) break;
      }
      const matches = await api
        .siegeMatches(scope, guildName)
        .catch(() => ({ matches: [] as SiegeMatchSummary[] }));
      setRemote(battles);
      setMatchSummaries(matches.matches);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "讀取雲端據點戰紀錄失敗");
    } finally {
      setLoading(false);
    }
  }, [user, scope, account?.guild]);

  useEffect(() => {
    void fetchRemote();
  }, [fetchRemote]);

  useEffect(() => {
    void loadLocalSiegeBattles().then(setLocal);
  }, []);

  useEffect(() => {
    if (!user) {
      setToken(null);
      setFreshToken("");
      return;
    }
    void api
      .siegeToken()
      .then((res) => setToken(res.token))
      .catch(() => setToken(null));
  }, [user]);

  const allBattles = useMemo(() => mergeSiegeBattles(remote, local), [remote, local]);

  const myGuild = useMemo(() => {
    const fromAccount = account?.guild?.trim();
    if (fromAccount) return fromAccount;
    const counts = new Map<string, number>();
    for (const battle of allBattles) {
      const name = battle.guildName?.trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  }, [account?.guild, allBattles]);

  const matches = useMemo(
    () => buildSiegeMatches(allBattles, myGuild, matchSummaries),
    [allBattles, myGuild, matchSummaries],
  );
  const selected = useMemo(
    () => matches.find((match) => match.key === selectedMatch) ?? null,
    [matches, selectedMatch],
  );
  /** 對局詳情的篩選選項（只列出這場對局實際出現過的成員 / 魔靈） */
  const matchFilterOptions = useMemo(() => {
    const battles = selected?.battles ?? [];
    return {
      members: siegeMemberOptions(battles, myGuild, true),
      opponents: siegeMemberOptions(battles, myGuild, false),
      monsters: monsterOptionsOf(battles),
    };
  }, [selected, myGuild]);

  const matchRows = useMemo(
    () =>
      selected
        ? siegeFilterBattles(selected.battles, myGuild, {
            side: matchSide,
            member: matchMember,
            oppMember: matchOppMember,
            monsterId: matchMonster === "all" ? 0 : Number(matchMonster),
          })
        : [],
    [selected, matchSide, myGuild, matchMember, matchOppMember, matchMonster],
  );

  const matchFiltered = matchMember !== "all" || matchOppMember !== "all" || matchMonster !== "all";
  const matchSideTotal = !selected
    ? 0
    : matchSide === "offense"
      ? selected.offense
      : matchSide === "defense"
        ? selected.defense
        : selected.battles.length;

  useEffect(() => {
    if (selectedMatch && !matches.some((match) => match.key === selectedMatch)) setSelectedMatch(null);
  }, [matches, selectedMatch]);

  useEffect(() => {
    setMatchShow(MATCH_PAGE);
  }, [selectedMatch, matchSide, matchMember, matchOppMember, matchMonster]);

  useEffect(() => {
    // 換一場對局時把篩選清掉，避免沿用上一場的成員 / 魔靈
    setMatchMember("all");
    setMatchOppMember("all");
    setMatchMonster("all");
  }, [selectedMatch]);

  const stats = useMemo(() => {
    const wins = allBattles.filter((battle) => siegeWinOf(battle, myGuild)).length;
    const losses = allBattles.length - wins;
    const counterTeams = groupTeams(allBattles, "counter");
    const defenseTeams = groupTeams(allBattles, "defense");
    const guilds = new Set(allBattles.map((battle) => battle.guildName).filter(Boolean));
    const last = allBattles.reduce((max, battle) => Math.max(max, battle.time || 0), 0);
    return { wins, losses, wr: winRate(wins, allBattles.length), counterTeams, defenseTeams, guilds: guilds.size, last };
  }, [allBattles, myGuild]);

  const typeOptions = useMemo(
    () => [...new Set(allBattles.map((battle) => battle.battleType).filter(Boolean))].sort(),
    [allBattles],
  );
  const guildOptions = useMemo(
    () => [...new Set(allBattles.map((battle) => battle.oppGuildName).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allBattles],
  );

  /** 列表檢視的成員／敵方成員／魔靈篩選選項（只列出實際出現過的） */
  const listFilterOptions = useMemo(
    () => ({
      members: siegeMemberOptions(allBattles, myGuild, true),
      opponents: siegeMemberOptions(allBattles, myGuild, false),
      monsters: monsterOptionsOf(allBattles),
    }),
    [allBattles, myGuild],
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const memberScoped = siegeFilterBattles(allBattles, myGuild, {
      member: listMember,
      oppMember: listOppMember,
      monsterId: listMonster === "all" ? 0 : Number(listMonster),
    });
    return memberScoped.filter((battle) => {
      const win = siegeWinOf(battle, myGuild);
      if (result === "win" && !win) return false;
      if (result === "loss" && win) return false;
      if (type !== "all" && battle.battleType !== type) return false;
      if (guild !== "all" && battle.oppGuildName !== guild) return false;
      if (!term) return true;
      const haystack = [
        battle.wizardName,
        battle.oppWizardName,
        battle.guildName,
        battle.oppGuildName,
        ...battle.counter.map(monsterName),
        ...battle.defense.map(monsterName),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [allBattles, q, result, type, guild, myGuild, listMember, listOppMember, listMonster]);

  const listFiltered = listMember !== "all" || listOppMember !== "all" || listMonster !== "all";

  useEffect(() => {
    setPage(0);
  }, [q, result, type, guild, scope, listMember, listOppMember, listMonster]);

  useEffect(() => {
    // 切換「我的紀錄／公會紀錄」時重設列表的成員篩選，避免留著另一邊才有的成員
    setListMember("all");
    setListOppMember("all");
    setListMonster("all");
  }, [scope]);

  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  const importFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    setError(null);
    const found: SiegeBattle[] = [];
    try {
      for (const file of [...files]) {
        if (/\.json$/i.test(file.name)) {
          const text = await file.text();
          found.push(...parseSiegeJson(text));
        } else {
          const res = await readSiegeLogFile(file, (read, total, count) => {
            setProgress({
              name: file.name,
              pct: total ? Math.min(100, Math.round((read / total) * 100)) : 0,
              found: count,
            });
          });
          found.push(...res.battles);
        }
      }
    } catch {
      notify("讀取檔案失敗", "err");
    } finally {
      setImporting(false);
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }

    const merged = mergeSiegeBattles(found);
    if (merged.length === 0) {
      notify("沒有找到可匯入的據點戰紀錄（需要三隻防守＋勝負）", "err");
      return;
    }

    const nextLocal = mergeSiegeBattles(local, merged);
    await saveLocalSiegeBattles(nextLocal);
    setLocal(nextLocal);

    let uploaded = 0;
    if (user) {
      try {
        // 伺服器一次最多 500 場；full_log 可能一次匯入上千筆，分批上傳
        for (let i = 0; i < merged.length; i += 400) {
          const res = await api.uploadSiegeBattles(merged.slice(i, i + 400));
          uploaded += res.inserted;
        }
        await fetchRemote();
      } catch (err) {
        notify(`已存到本機，但雲端上傳失敗：${err instanceof ApiError ? err.message : "請稍後再試"}`, "err");
      }
    }
    notify(`已匯入 ${merged.length} 場據點戰紀錄${uploaded ? `，雲端新增 ${uploaded} 場` : ""}`);
  };

  const createToken = async () => {
    setTokenBusy(true);
    try {
      const res = await api.createSiegeToken();
      setFreshToken(res.token);
      setToken({ prefix: res.prefix, createdAt: res.createdAt, lastUsedAt: null });
      notify("已產生上傳金鑰；金鑰只會顯示這一次，請立刻複製到 SWEX 外掛設定");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "產生金鑰失敗", "err");
    } finally {
      setTokenBusy(false);
    }
  };

  const revokeToken = async () => {
    if (!confirm("要撤銷目前的據點戰上傳金鑰嗎？SWEX 外掛會停止上傳。")) return;
    setTokenBusy(true);
    try {
      await api.revokeSiegeToken();
      setToken(null);
      setFreshToken("");
      notify("已撤銷上傳金鑰");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "撤銷金鑰失敗", "err");
    } finally {
      setTokenBusy(false);
    }
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 1600);
      notify("已複製");
    } catch {
      notify("瀏覽器無法自動複製，請手動選取文字", "err");
    }
  };

  const clearLocal = async () => {
    if (!confirm("要清除這台裝置匯入的據點戰紀錄嗎？雲端紀錄不受影響。")) return;
    await clearLocalSiegeBattles();
    setLocal([]);
    notify("已清除本機據點戰紀錄");
  };

  const pluginUrl = useMemo(() => new URL("plugins/swtick-siege.js?v=1.5.8", document.baseURI).href, []);
  const readmeUrl = useMemo(() => new URL("plugins/swtick-siege.README.txt", document.baseURI).href, []);
  const licenseUrl = useMemo(() => new URL("plugins/swtick-siege.LICENSE.txt", document.baseURI).href, []);
  const siteUrl = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="card">
        <div className="card-head">
          <div style={{ minWidth: 0 }}>
            <div className="card-title">
              <Swords size={14} className="gold" style={{ verticalAlign: -2, marginRight: 5 }} />
              據點戰紀錄
              <span className="dim tiny" style={{ fontWeight: 400, marginLeft: 6 }}>
                {allBattles.length} 場
              </span>
            </div>
            <div className="card-sub">
              自動收集據點進攻 / 防守紀錄；在遊戲內查看據點防守、攻擊隊伍或戰報時就會上傳，不一定要自己打完一場。
              開過「賽季記錄」也會上傳三方公會、名次與獎牌，所以沒有戰報的對局也會顯示。
              也可以手動匯入 SWGT 3MDC JSON 或 full_log.txt。目前顯示{scope === "guild" ? "同公會" : "我的"}紀錄。
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="tabs">
              <button type="button" className={`tab ${scope === "mine" ? "active" : ""}`} onClick={() => setScope("mine")}>
                我的紀錄
              </button>
              <button type="button" className={`tab ${scope === "guild" ? "active" : ""}`} onClick={() => setScope("guild")}>
                公會紀錄
              </button>
            </span>
            <span className="tabs">
              <button
                type="button"
                className={`tab ${view === "matches" ? "active" : ""}`}
                onClick={() => setView("matches")}
              >
                <Layers size={12} style={{ verticalAlign: -2, marginRight: 3 }} />
                對局
              </button>
              <button
                type="button"
                className={`tab ${view === "list" ? "active" : ""}`}
                onClick={() => setView("list")}
              >
                列表
              </button>
            </span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void fetchRemote()} disabled={loading}>
              <RefreshCw size={12} className={loading ? "spin" : ""} /> 重新整理
            </button>
          </div>
        </div>

        <div className="card-pad col" style={{ gap: 12 }}>
          {error && <div className="tiny" style={{ color: "var(--red)" }}>⚠ {error}</div>}
          {!user && (
            <div className="tiny dim">
              未登入：目前只會顯示這台裝置匯入的紀錄。登入後可產生上傳金鑰，讓 SWEX 外掛自動上傳到雲端。
            </div>
          )}

          <div className="grid g4">
            <div className="stat-tile">
              <div className="k">場次</div>
              <div className="v">{allBattles.length}</div>
              <div className="tiny dim">{stats.guilds} 個對手公會</div>
            </div>
            <div className="stat-tile">
              <div className="k">勝 / 敗</div>
              <div className="v">
                <span style={{ color: "var(--green)" }}>{stats.wins}</span>
                <span className="dim" style={{ fontSize: 14 }}> / </span>
                <span style={{ color: "var(--red)" }}>{stats.losses}</span>
              </div>
              <div className="tiny dim">勝率 {stats.wr}%</div>
            </div>
            <div className="stat-tile">
              <div className="k">進攻隊</div>
              <div className="v">{stats.counterTeams.length}</div>
              <div className="tiny dim">防守隊 {stats.defenseTeams.length}</div>
            </div>
            <div className="stat-tile">
              <div className="k">最近紀錄</div>
              <div className="v" style={{ fontSize: 16 }}>{stats.last ? dateText(stats.last) : "—"}</div>
              <div className="tiny dim">{local.length} 場在本機</div>
            </div>
          </div>

          <div className="siege-upload-box">
            <div className="row between wrap" style={{ gap: 8 }}>
              <div>
                <div className="card-title" style={{ marginBottom: 2 }}>
                  <KeyRound size={13} className="gold" style={{ verticalAlign: -2, marginRight: 4 }} />
                  自動上傳（SWEX 外掛）
                </div>
                <div className="tiny dim">
                  外掛只上傳據點戰進攻紀錄，不會上傳帳號存檔或符文庫。
                </div>
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <a className="btn btn-sm btn-ghost" href={pluginUrl} download>
                  <Download size={12} /> 下載外掛
                </a>
                <a className="btn btn-sm btn-ghost" href={readmeUrl} target="_blank" rel="noreferrer">
                  安裝說明
                </a>
                <a className="btn btn-sm btn-ghost" href={licenseUrl} target="_blank" rel="noreferrer">
                  授權 / 致謝
                </a>
              </div>
            </div>

            {user ? (
              <>
                <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                  {token ? (
                    <span className="chip gold">
                      已建立金鑰 · {token.prefix}…
                      {token.lastUsedAt ? ` · 最後使用 ${dateText(token.lastUsedAt)}` : " · 尚未使用"}
                    </span>
                  ) : (
                    <span className="chip muted">尚未建立上傳金鑰</span>
                  )}
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void createToken()} disabled={tokenBusy}>
                    <KeyRound size={12} /> {token ? "重新產生金鑰" : "產生上傳金鑰"}
                  </button>
                  {token && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void revokeToken()} disabled={tokenBusy}>
                      <Trash2 size={12} /> 撤銷
                    </button>
                  )}
                </div>
                {freshToken && (
                  <div className="siege-token-row">
                    <code className="mono">{freshToken}</code>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void copy(freshToken, "token")}>
                      {copied === "token" ? <Check size={12} /> : <Copy size={12} />}
                      {copied === "token" ? "已複製" : "複製"}
                    </button>
                  </div>
                )}
                <div className="tiny dim" style={{ marginTop: 8, lineHeight: 1.75 }}>
                  1. 下載外掛，放到 <span className="mono">SWEX Files Path/plugins/swtick-siege.js</span>，重開 SWEX 並啟用。
                  <br />
                  2. 外掛設定的網站網址填 <span className="mono">{siteUrl}</span>，貼上剛剛產生的 <span className="mono">swt_…</span> 金鑰。
                  <br />
                  3. 在遊戲內查看據點防守、攻擊隊伍、戰報或「賽季記錄」，外掛會自動上傳；回到這頁按「重新整理」。
                  <br />
                  4. 只開過「賽季記錄」也會上傳三方公會、名次與獎牌，就算 0 場戰報也能看到對局。
                </div>
              </>
            ) : (
              <div className="tiny dim" style={{ marginTop: 8 }}>
                登入後可在這裡產生上傳金鑰。未登入時仍可用下面的手動匯入。
              </div>
            )}
          </div>

          <div
            className={`dropzone ${drag ? "hover" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void importFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            style={{ cursor: "pointer", padding: "20px 16px" }}
          >
            <div className="dz-icon"><Upload size={22} /></div>
            <div style={{ fontWeight: 700 }}>
              {importing
                ? progress
                  ? `讀取 ${progress.name}… ${progress.pct}%（找到 ${progress.found} 場）`
                  : "解析中…"
                : "拖放 3MDC JSON / full_log.txt 到這裡"}
            </div>
            <div className="tiny dim">
              支援 SWGT 外掛存下來的 <span className="mono">3MDC-*.json</span>、單場 3MDC 物件或 SWEX full_log.txt。
              {user ? " 登入狀態下會同時上傳到雲端。" : " 未登入只存這台裝置。"}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".json,.txt,.log,application/json,text/plain"
              multiple
              hidden
              onChange={(e) => void importFiles(e.target.files)}
            />
          </div>

          {view === "matches" ? (
            selected ? (
              <div className="col" style={{ gap: 12 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelectedMatch(null)}>
                    <ChevronLeft size={13} /> 返回對局
                  </button>
                  <span className="row" style={{ gap: 6 }}>
                    <span className="chip gold">{selected.season ? `第${selected.season}季` : "賽季 —"}</span>
                    {siegeMatchLive(selected) ? (
                      <span className="chip">進行中 · 名次未定</span>
                    ) : (
                      <>
                        {selected.ourRank && <span className="chip gold">第{selected.ourRank}名</span>}
                        {selected.increment != null && (
                          <span className={`chip ${selected.increment < 0 ? "red" : "green"}`}>
                            {medalText(selected.increment)} 獎牌
                          </span>
                        )}
                      </>
                    )}
                  </span>
                </div>

                <div>
                  <div className="card-title" style={{ fontSize: 16 }}>
                    我方 vs {siegeOpponentLabel(selected.opponents) || "—"}
                  </div>
                  <div className="tiny dim">
                    {dateText(selected.start)} ~ {dateText(selected.end)} · {myGuild || "我方公會"} ·{" "}
                    {selected.battles.length} 場
                    {selected.siegeId ? ` · Siege ${selected.siegeId}` : ""}
                  </div>
                </div>

                {selected.guilds.length >= 2 && (
                  <div className="siege-match-guilds">
                    {selected.guilds.map((guild, index) => {
                      const mine = Boolean(myGuild) && normalizeGuildName(guild.name) === normalizeGuildName(myGuild);
                      return (
                        <div key={`${guild.id}-${guild.name}`} className={`siege-match-guild ${mine ? "is-mine" : ""}`}>
                          <span className="siege-match-pos">{index + 1}</span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="siege-match-name">
                              {guild.name || `#${guild.id}`}
                              {mine ? " · 我方" : ""}
                            </div>
                            <div className="tiny dim">
                              {[
                                guild.rating ? siegeRankLabel(guild.rating) : "",
                                guild.score ? `${Math.round(guild.score).toLocaleString("zh-TW")} 分` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </div>
                          </div>
                          {!siegeMatchLive(selected) && guild.increment != null && (
                            <span className={`chip ${guild.increment < 0 ? "red" : "gold"}`}>
                              {medalText(guild.increment)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {selected.battles.length === 0 ? (
                  <div className="empty tiny" style={{ padding: "20px 16px" }}>
                    這場對局還沒有戰報。對局摘要已從賽季記錄取得；在遊戲內打開「戰報」的進攻紀錄與防守紀錄
                    分頁後，外掛會自動上傳公會成員的紀錄（防守紀錄只有我方三隻防守隊，對手進攻隊遊戲不提供）。
                  </div>
                ) : (
                  <>
                    <div className="row between wrap" style={{ gap: 8 }}>
                      <span className="tabs">
                        <button type="button" className={`tab ${matchSide === "all" ? "active" : ""}`} onClick={() => setMatchSide("all")}>
                          全部 ({selected.battles.length})
                        </button>
                        <button type="button" className={`tab ${matchSide === "offense" ? "active" : ""}`} onClick={() => setMatchSide("offense")}>
                          我方進攻 ({selected.offense})
                        </button>
                        <button type="button" className={`tab ${matchSide === "defense" ? "active" : ""}`} onClick={() => setMatchSide("defense")}>
                          我方防守 ({selected.defense})
                        </button>
                      </span>
                      <span className="tiny dim">
                        我方 {selected.wins}W / {selected.losses}L
                      </span>
                    </div>

                    <div className="row wrap siege-match-filters" style={{ gap: 8 }}>
                      <span className="tiny dim">篩選</span>
                      <select
                        className="select"
                        style={{ width: 170 }}
                        value={matchMember}
                        onChange={(e) => setMatchMember(e.target.value)}
                        title="只看某位公會成員的紀錄"
                      >
                        <option value="all">公會成員：全部</option>
                        {matchFilterOptions.members.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <select
                        className="select"
                        style={{ width: 170 }}
                        value={matchOppMember}
                        onChange={(e) => setMatchOppMember(e.target.value)}
                        title="只看某位敵方公會成員的紀錄"
                      >
                        <option value="all">敵方成員：全部</option>
                        {matchFilterOptions.opponents.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <select
                        className="select"
                        style={{ width: 170 }}
                        value={matchMonster}
                        onChange={(e) => setMatchMonster(e.target.value)}
                        title="只看隊伍中含有這隻魔靈的紀錄"
                      >
                        <option value="all">魔靈：全部</option>
                        {matchFilterOptions.monsters.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      {matchFiltered && (
                        <>
                          <span className="chip muted">
                            {matchRows.length} / {matchSideTotal} 筆
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => {
                              setMatchMember("all");
                              setMatchOppMember("all");
                              setMatchMonster("all");
                            }}
                          >
                            清除篩選
                          </button>
                        </>
                      )}
                    </div>

                    {matchRows.length === 0 ? (
                      <div className="empty tiny" style={{ padding: "20px 16px" }}>
                        {matchFiltered
                          ? "沒有符合篩選條件的紀錄，試試「清除篩選」。"
                          : "這場對局沒有符合的紀錄。"}
                      </div>
                    ) : (
                      <>
                        <BattleTable rows={matchRows.slice(0, matchShow)} onDetail={setDetail} myGuild={myGuild} />
                        {matchRows.length > matchShow && (
                          <div className="row" style={{ justifyContent: "center", padding: "8px 0" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setMatchShow((count) => count + MATCH_PAGE)}
                            >
                              顯示更多（已顯示 {Math.min(matchShow, matchRows.length)} / {matchRows.length}）
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="col" style={{ gap: 8 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="tiny dim">
                    共 {matches.length} 場對局；Guild 1 固定是我方，Guild 2 / 3 是對手，按「詳細資料」看該場進攻 / 防守紀錄。
                  </span>
                  {local.length > 0 && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void clearLocal()}>
                      <Trash2 size={11} /> 清除本機
                    </button>
                  )}
                </div>

                {matches.length === 0 ? (
                  <div className="empty" style={{ padding: "28px 16px" }}>
                    還沒有對局資料。安裝外掛上傳戰報 / 賽季記錄，或把 3MDC JSON / full_log.txt 拖進來。
                  </div>
                ) : (
                  <div className="table-scroll">
                    <table className="table siege-battle-table">
                      <thead>
                        <tr>
                          <th>日期</th>
                          <th>賽季</th>
                          <th>Guild 1（我方）</th>
                          <th>Guild 2</th>
                          <th>Guild 3</th>
                          <th>名次 / 獎牌</th>
                          <th>詳細資料</th>
                        </tr>
                      </thead>
                      <tbody>
                        {matches.map((match) => {
                          const live = siegeMatchLive(match);
                          const label = (opponent: (typeof match.opponents)[number] | undefined) => {
                            if (!opponent) return "—";
                            const duplicates =
                              match.opponents.filter(
                                (item) => normalizeGuildName(item.name) === normalizeGuildName(opponent.name),
                              ).length > 1;
                            return duplicates && opponent.id ? `${opponent.name} (#${opponent.id})` : opponent.name;
                          };
                          return (
                            <tr key={match.key}>
                              <td className="tiny dim mono">
                                <div>{dateText(match.start)}</div>
                                {match.end !== match.start && <div>{dateText(match.end)}</div>}
                              </td>
                              <td>
                                <span className="chip gold">{match.season ? `第${match.season}季` : "—"}</span>
                              </td>
                              <td>
                                <b>{myGuild || "我方公會"}</b>
                                <div className="tiny dim">
                                  {match.battles.length === 0 && match.hasSummary
                                    ? "尚無戰報 · 只有對局摘要"
                                    : `${match.offense} 進攻 / ${match.defense} 防守 · ${match.wins}W / ${match.losses}L`}
                                </div>
                              </td>
                              <td>{label(match.opponents[0])}</td>
                              <td>{label(match.opponents[1])}</td>
                              <td>
                                {live ? (
                                  <span className="chip">進行中</span>
                                ) : (
                                  <>
                                    <div>{match.ourRank ? `第${match.ourRank}名` : "—"}</div>
                                    {match.increment != null && (
                                      <div
                                        className="tiny mono"
                                        style={{ color: match.increment > 0 ? "var(--gold)" : match.increment < 0 ? "var(--red)" : "var(--muted-2)" }}
                                      >
                                        {medalText(match.increment)} 獎牌
                                      </div>
                                    )}
                                  </>
                                )}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  onClick={() => {
                                    setSelectedMatch(match.key);
                                    setMatchSide("all");
                                  }}
                                >
                                  詳細資料
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          ) : (
            <>
              <div className="row between wrap" style={{ gap: 8 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <div style={{ position: "relative" }}>
                    <Search size={13} style={{ position: "absolute", left: 9, top: 10, color: "var(--muted-2)" }} />
                    <input
                      className="input"
                      style={{ width: 210, paddingLeft: 28 }}
                      placeholder="搜尋玩家 / 公會 / 魔靈…"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </div>
                  <select className="select" style={{ width: 100 }} value={result} onChange={(e) => setResult(e.target.value as typeof result)}>
                    <option value="all">全部結果</option>
                    <option value="win">勝利</option>
                    <option value="loss">失敗</option>
                  </select>
                  <select className="select" style={{ width: 130 }} value={type} onChange={(e) => setType(e.target.value)}>
                    <option value="all">全部類型</option>
                    {typeOptions.map((value) => (
                      <option key={value} value={value}>{value}</option>
                    ))}
                  </select>
                  <select className="select" style={{ width: 160 }} value={guild} onChange={(e) => setGuild(e.target.value)}>
                    <option value="all">全部對手公會</option>
                    {guildOptions.map((value) => (
                      <option key={value} value={value}>{value}</option>
                    ))}
                  </select>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <span className="tiny dim">{filtered.length} 場符合</span>
                  {local.length > 0 && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void clearLocal()}>
                      <Trash2 size={11} /> 清除本機
                    </button>
                  )}
                </div>
              </div>

              <div className="row wrap siege-match-filters" style={{ gap: 8 }}>
                <span className="tiny dim">篩選</span>
                <select
                  className="select"
                  style={{ width: 170 }}
                  value={listMember}
                  onChange={(e) => setListMember(e.target.value)}
                  title="只看某位公會成員的進攻 / 防守紀錄（進行中的據點戰也適用）"
                >
                  <option value="all">公會成員：全部</option>
                  {listFilterOptions.members.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  style={{ width: 170 }}
                  value={listOppMember}
                  onChange={(e) => setListOppMember(e.target.value)}
                  title="只看對面特定公會成員的紀錄（進行中的據點戰也適用）"
                >
                  <option value="all">敵方成員：全部</option>
                  {listFilterOptions.opponents.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  style={{ width: 170 }}
                  value={listMonster}
                  onChange={(e) => setListMonster(e.target.value)}
                  title="只看隊伍中含有這隻魔靈的紀錄"
                >
                  <option value="all">魔靈：全部</option>
                  {listFilterOptions.monsters.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {listFiltered && (
                  <>
                    <span className="chip muted">
                      {filtered.length} / {allBattles.length} 場
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setListMember("all");
                        setListOppMember("all");
                        setListMonster("all");
                      }}
                    >
                      清除篩選
                    </button>
                  </>
                )}
              </div>

              {filtered.length === 0 ? (
                <div className="empty" style={{ padding: "28px 16px" }}>
                  {listFiltered || q.trim() || result !== "all" || type !== "all" || guild !== "all"
                    ? "沒有符合篩選條件的紀錄，試試調整或「清除篩選」。"
                    : "還沒有據點戰紀錄。安裝外掛自動上傳，或把 3MDC JSON / full_log.txt 拖進來。"}
                </div>
              ) : (
                <>
                  <BattleTable rows={pageRows} onDetail={setDetail} myGuild={myGuild} />
                  <div className="row between wrap" style={{ gap: 8 }}>
                    <span className="tiny dim">
                      第 {page + 1} / {pageCount} 頁 · 共 {filtered.length} 場
                    </span>
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                        上一頁
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" disabled={page + 1 >= pageCount} onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}>
                        下一頁
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>
        <TeamStatCard
          title="常用進攻隊"
          rows={stats.counterTeams}
          tone="good"
          empty="還沒有足夠的進攻隊紀錄。"
        />
        <TeamStatCard
          title="常遇到的防守隊"
          rows={stats.defenseTeams}
          tone="bad"
          empty="還沒有足夠的防守隊紀錄。"
        />
      </div>

      {detail && (
        <Modal title={`據點戰紀錄 · ${detail.wizardName || `#${detail.wizardId}`}`} onClose={() => setDetail(null)} width={640}>
          <div className="col" style={{ gap: 12 }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              {(() => {
                const side = siegeSideOf(detail, myGuild);
                const win = siegeWinOf(detail, myGuild);
                const label =
                  side === "defense"
                    ? win
                      ? "防守勝利"
                      : "防守失敗"
                    : side === "offense"
                      ? win
                        ? "進攻勝利"
                        : "進攻失敗"
                      : win
                        ? "勝利"
                        : "失敗";
                return <span className={`chip ${win ? "green" : "red"}`}>{label}</span>;
              })()}
              <span className="tiny dim">
                {dateText(detail.time)} · {siegeSeasonLabel(detail.time)} · {detail.battleType} · {siegeRankLabel(detail.rank)}
              </span>
            </div>
            <div className="siege-detail-row">
              <div>
                <div className="tiny dim" style={{ marginBottom: 4 }}>進攻方</div>
                <b>{detail.wizardName || `#${detail.wizardId}`}</b>
                <div className="tiny dim">{detail.guildName || "—"}</div>
                <div style={{ marginTop: 6 }}>
                  {detail.counter.length > 0 ? (
                    <TeamIcons ids={detail.counter} size={34} />
                  ) : (
                    <span className="tiny dim">隊伍未知（遊戲防守紀錄未提供）</span>
                  )}
                </div>
              </div>
              <div style={{ flex: 1, textAlign: "right" }}>
                <div className="tiny dim" style={{ marginBottom: 4 }}>防守方</div>
                <b>{detail.oppWizardName || "—"}</b>
                <div className="tiny dim">{detail.oppGuildName || "—"}</div>
                <div style={{ marginTop: 6, display: "flex", justifyContent: "flex-end" }}><TeamIcons ids={detail.defense} size={34} /></div>
              </div>
            </div>
            <div className="tiny dim">
              魔靈：{detail.counter.length > 0 ? detail.counter.map(monsterName).join(" / ") : "未知"} vs{" "}
              {detail.defense.map(monsterName).join(" / ")}
            </div>

            {detail.counter.length > 0 && (
              <>
                <div className="row between wrap" style={{ gap: 8, marginTop: 2 }}>
                  <div className="card-title">進攻隊符文／神器</div>
                  <span className="tiny dim">當時的進攻配置；由進攻者的 SWEX 外掛在開戰／查看隊伍時記錄</span>
                </div>
                <div className="col" style={{ gap: 6 }}>
                  {detail.counter.map((id) => {
                    const entry = detail.counterBuilds?.units.find((unit) => unit.master === id);
                    return (
                      <div key={`build-${id}`} className="row between" style={{ gap: 8 }}>
                        <span className="row" style={{ gap: 8, alignItems: "center" }}>
                          <MonsterIcon id={id} size={26} />
                          <span>{monsterName(id)}</span>
                        </span>
                        {entry ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() =>
                              setBuildView({
                                entry,
                                snapshot: detail.counterBuilds!,
                                wizardName: detail.wizardName,
                              })
                            }
                          >
                            查看符文／神器
                          </button>
                        ) : (
                          <span
                            className="tiny dim"
                            title="這筆紀錄沒有附帶該魔靈的符文／神器快照。若是隊友的進攻，需隊友本人也安裝 SwTickSiegeLogger 並上傳；或在更新外掛後重新查看該場戰報補抓"
                          >
                            無快照
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                {!detail.counter.some((id) => detail.counterBuilds?.units.some((unit) => unit.master === id)) && (
                  <div className="tiny dim" style={{ lineHeight: 1.65 }}>
                    目前還沒有進攻隊的符文／神器快照。若進攻者是隊友，你的外掛只能記錄自己的帳號，需隊友本人也安裝
                    SwTickSiegeLogger 並上傳自己的進攻紀錄（或更新外掛後在遊戲內重新查看該場戰報再試一次）。
                  </div>
                )}
              </>
            )}

            <div className="row between wrap" style={{ gap: 8, marginTop: 2 }}>
              <div className="card-title">防守隊符文／神器</div>
              <span className="tiny dim">當時的防守配置；開戰封包／查看防守隊伍時會記錄</span>
            </div>
            <div className="col" style={{ gap: 6 }}>
              {detail.defense.map((id) => {
                const entry = detail.defenseBuilds?.units.find((unit) => unit.master === id);
                return (
                  <div key={`def-build-${id}`} className="row between" style={{ gap: 8 }}>
                    <span className="row" style={{ gap: 8, alignItems: "center" }}>
                      <MonsterIcon id={id} size={26} />
                      <span>{monsterName(id)}</span>
                    </span>
                    {entry ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() =>
                          setBuildView({
                            entry,
                            snapshot: detail.defenseBuilds!,
                            wizardName: detail.oppWizardName,
                          })
                        }
                      >
                        查看符文／神器
                      </button>
                    ) : (
                      <span
                        className="tiny dim"
                        title="這筆紀錄上傳時沒有附帶該魔靈的符文／神器快照；請防守方更新外掛後，在遊戲內重新查看防守隊伍／戰報即可補上"
                      >
                        無快照
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </Modal>
      )}

      {buildView && (
        <SiegeBuildModal
          snapshot={buildView.snapshot}
          entry={buildView.entry}
          wizardName={buildView.wizardName}
          onClose={() => setBuildView(null)}
        />
      )}
    </div>
  );
}
