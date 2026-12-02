import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Info, Sparkles, Target } from "lucide-react";
import { MONSTER_MAP, useStore } from "../store";
import { NumberInput } from "../components/ui";
import { SET_BY_ID, STAT_TYPES } from "../lib/constants";
import { artifactMainText, artifactSubText } from "../lib/artifacts";
import {
  planWorldBossUpgrade,
  WB_DAMAGE_PER_POWER,
  WB_DAILY_PER_POWER,
  type WbUpgradePlan,
} from "../lib/worldBossUpgrade";
import type { Rune } from "../lib/types";

const statLabel = (t: number) => STAT_TYPES[t]?.label ?? String(t);
const statValue = (t: number, v: number) => `${statLabel(t)}+${v}${STAT_TYPES[t]?.pct ? "%" : ""}`;
const runeTitle = (r: Rune) => `${SET_BY_ID[r.set]?.name ?? `套裝${r.set}`} ${r.slot}號 ${statValue(r.main.t, r.main.v)}`;
const runeSubs = (r: Rune) =>
  r.subs.map((s) => `${statValue(s.t, s.v)}${s.g ? `（精煉${s.g}）` : ""}`).join("、");

/**
 * 世界王：鎖定前 N 隻、只強化最尾 M 隻。
 * 依世界王傷害公式（HP/16 + ATK + DEF + 4×SPD/CR/CD/RES/ACC）計算，
 * 不會使用被鎖定魔靈身上的符文 / 神器。
 */
export function WorldBossUpgradePanel({ defaultUnitIds }: { defaultUnitIds: number[] }) {
  const account = useStore((s) => s.account);
  const bonus = useStore((s) => s.settings.bonus);
  const excludedRunes = useStore((s) => s.settings.excludedRunes);
  const [lockCount, setLockCount] = useState(40);
  const [improveCount, setImproveCount] = useState(20);
  const [allowArtifacts, setAllowArtifacts] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WbUpgradePlan | null>(null);
  const [open, setOpen] = useState<Set<number>>(() => new Set());

  /** 優先用存檔裡的世界王出戰 60 隻；沒有就用目前建議名單 */
  const sourceIds = useMemo(() => {
    const used = account?.worldBoss?.usedUnits ?? [];
    if (used.length > 0) return used;
    return defaultUnitIds;
  }, [account, defaultUnitIds]);
  const usingSaved = (account?.worldBoss?.usedUnits?.length ?? 0) > 0;

  const run = () => {
    if (!account) return;
    if (sourceIds.length < 2) {
      setError("可分析的魔靈不足，請先在存檔加入世界王出戰名單。");
      return;
    }
    setError(null);
    setRunning(true);
    setResult(null);
    setOpen(new Set());
    // 先讓「分析中」渲染，再做同步運算
    window.setTimeout(() => {
      try {
        const plan = planWorldBossUpgrade(account, {
          unitIds: sourceIds,
          lockCount,
          improveCount,
          bonus,
          excludedRunes,
          allowArtifacts,
          monsterOf: (id) => MONSTER_MAP.get(id),
        });
        if (!plan) setError("沒有可分析的魔靈（請確認名單與數量）。");
        else setResult(plan);
      } catch (err) {
        setError(String(err));
      } finally {
        setRunning(false);
      }
    }, 40);
  };

  const toggle = (id: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head">
        <div style={{ minWidth: 0 }}>
          <div className="card-title row" style={{ gap: 7 }}>
            <Target size={15} className="gold" /> 世界王：鎖定前 N 隻，只強化最尾 M 隻
          </div>
          <div className="card-sub">
            依世界王傷害公式「HP/16 + ATK + DEF + 4 ×（速度 + 暴率 + 暴傷 + 抵抗 + 命中）」計算戰鬥力；
            預估每場傷害 ≈ {WB_DAMAGE_PER_POWER} × 戰鬥力、每日 ≈ {WB_DAILY_PER_POWER} × 戰鬥力（3 場）。
            <br />
            鎖定的魔靈（依目前戰鬥力由高到低）身上的符文與神器都不會被使用；其餘魔靈可以使用未裝備或其他魔靈身上的符文。
            預設不換神器：公式無法正確評估「追傷」副屬。
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="chip muted">{usingSaved ? `存檔出戰 ${sourceIds.length} 隻` : `建議名單 ${sourceIds.length} 隻`}</span>
        </div>
      </div>
      <div className="card-pad">
        <div className="row wrap" style={{ gap: 10, alignItems: "flex-end" }}>
          <label className="col" style={{ gap: 3 }}>
            <span className="tiny dim">鎖定前 N 隻</span>
            <NumberInput className="input mono" min={0} max={60} value={lockCount} onChange={setLockCount} style={{ width: 90 }} />
          </label>
          <label className="col" style={{ gap: 3 }}>
            <span className="tiny dim">只強化最尾 M 隻</span>
            <NumberInput className="input mono" min={1} max={60} value={improveCount} onChange={setImproveCount} style={{ width: 90 }} />
          </label>
          <label className="row tiny" style={{ gap: 5, cursor: "pointer", paddingBottom: 7 }}>
            <input type="checkbox" checked={allowArtifacts} onChange={(e) => setAllowArtifacts(e.target.checked)} />
            連神器一起換
          </label>
          <button type="button" className="btn btn-sm btn-primary" onClick={run} disabled={running || !account}>
            <Sparkles size={13} /> {running ? "分析中…" : "分析並列出換法"}
          </button>
          <span className="tiny dim" style={{ paddingBottom: 7 }}>
            只做本頁建議，不會改動存檔。
          </span>
        </div>

        {!usingSaved && (
          <div className="tiny" style={{ color: "var(--gold)", marginTop: 8 }}>
            <Info size={11} /> 這份存檔沒有世界王出戰名單（worldboss_used_unit），目前改用上方建議的 {sourceIds.length} 隻分析。
          </div>
        )}
        {error && (
          <div className="chip red" style={{ marginTop: 8 }}>
            {error}
          </div>
        )}

        {result && (
          <div style={{ marginTop: 12 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <span className="chip muted">鎖定 {result.locked.length} 隻</span>
              <span className="chip muted">強化 {result.upgrades.length} 隻</span>
              <span className="chip muted">
                全部戰鬥力 {Math.round(result.totalBefore).toLocaleString()} → {Math.round(result.totalAfter).toLocaleString()}
              </span>
              <span className="chip gold">
                最尾 {result.upgrades.length} 隻 +{Math.round(result.improveAfter - result.improveBefore).toLocaleString()}
              </span>
              <span className="chip green">
                估計每日 +{Math.round(result.dailyGain).toLocaleString()}（每場 +{Math.round(result.perBattleGain).toLocaleString()}）
              </span>
              <span className="chip muted">換 {result.runeSwaps} 顆符文</span>
              {result.usedLockedRunes > 0 || result.usedLockedArtifacts > 0 ? (
                <span className="chip red">警告：用到鎖定魔靈的裝備</span>
              ) : (
                <span className="chip muted">未使用鎖定裝備</span>
              )}
            </div>

            <div className="table-scroll" style={{ marginTop: 8 }}>
              <table className="table" style={{ minWidth: 720 }}>
                <thead>
                  <tr>
                    <th>魔靈</th>
                    <th className="num">目前戰鬥力</th>
                    <th className="num">建議戰鬥力</th>
                    <th className="num">增加</th>
                    <th className="num">換符文</th>
                    <th>詳細</th>
                  </tr>
                </thead>
                <tbody>
                  {result.upgrades.map((u) => {
                    const delta = u.afterPower - u.beforePower;
                    const expanded = open.has(u.unit.id);
                    return (
                      <tr key={u.unit.id}>
                        <td>
                          <div className="col" style={{ gap: 0 }}>
                            <b>{u.unit.name?.trim() || u.monster.name}</b>
                            <span className="tiny dim">
                              {u.monster.name} · {u.monster.el === 1 ? "水" : ""}
                              {u.unit.stars}★
                            </span>
                          </div>
                        </td>
                        <td className="num mono">{Math.round(u.beforePower).toLocaleString()}</td>
                        <td className="num mono gold">{Math.round(u.afterPower).toLocaleString()}</td>
                        <td className="num mono" style={{ color: delta > 0 ? "var(--green)" : "var(--muted)" }}>
                          {delta > 0 ? "+" : ""}
                          {Math.round(delta)}
                        </td>
                        <td className="num">{u.runeChanges.length} 顆</td>
                        <td>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(u.unit.id)}>
                            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />} {expanded ? "收起" : "查看"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {result.upgrades
              .filter((u) => open.has(u.unit.id))
              .map((u) => (
                <div key={`detail-${u.unit.id}`} className="card-pad" style={{ borderTop: "1px solid var(--line-soft)" }}>
                  <div className="row between wrap" style={{ gap: 6, marginBottom: 6 }}>
                    <b>
                      {u.unit.name?.trim() || u.monster.name} · {Math.round(u.beforePower)} → {Math.round(u.afterPower)}
                    </b>
                    <span className="tiny dim">
                      HP {Math.round(u.beforeStats.hp)}→{Math.round(u.afterStats.hp)} · ATK {Math.round(u.beforeStats.atk)}→
                      {Math.round(u.afterStats.atk)} · DEF {Math.round(u.beforeStats.def)}→{Math.round(u.afterStats.def)}
                    </span>
                  </div>
                  {u.runeChanges.length === 0 ? (
                    <div className="tiny dim">這隻不需要換符文。</div>
                  ) : (
                    <div className="col" style={{ gap: 8 }}>
                      {u.runeChanges.map((c) => (
                        <div key={`${u.unit.id}-${c.slot}`} className="tiny">
                          <b>{c.slot}號：</b>
                          <span className="dim">{c.from ? runeTitle(c.from) : "（空）"}</span>
                          {" → "}
                          <span className="gold">{c.to ? runeTitle(c.to) : "（空）"}</span>
                          <div className="dim">
                            {c.from ? `原副屬：${runeSubs(c.from)}` : ""}
                            {c.from ? " ／ " : ""}
                            {c.to ? `新副屬：${runeSubs(c.to)}` : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {u.artifactChanges.length > 0 && (
                    <div className="col" style={{ gap: 4, marginTop: 8 }}>
                      <div className="tiny dim">神器</div>
                      {u.artifactChanges.map((c) => (
                        <div key={`${u.unit.id}-art-${c.type}`} className="tiny">
                          <b>{c.type === 1 ? "屬性" : "類型"}：</b>
                          <span className="dim">{c.from ? artifactMainText(c.from) : "（空）"}</span>
                          {" → "}
                          <span className="gold">{c.to ? artifactMainText(c.to) : "（空）"}</span>
                          {c.to && (
                            <span className="dim">
                              {" "}
                              · {c.to.subs.map((s) => artifactSubText(s)).join("、")}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

            <div className="tiny dim" style={{ marginTop: 8, lineHeight: 1.6 }}>
              計算方式：先依目前戰鬥力排序，鎖定前 {lockCount} 隻；只重配最尾 {improveCount} 隻。
              每個位置會從可用符文中挑選能令公式戰鬥力最高的組合（會一併計算套裝效果），
              不會使用鎖定魔靈身上的符文 / 神器。每日傷害為估計值，實際會有約 ±2% 的浮動。
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
