import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, Lock, Unlock, Ban, Droplet, Flame, Wind, Sun, Moon } from "lucide-react";
import { ELEMENTS, SET_BY_ID, STAT_TYPES, type StatKey } from "../lib/constants";
import { monsterOf } from "../store";
import type { Artifact, Monster, Rune, Stats } from "../lib/types";
import { runeScore, type BaseStats } from "../lib/stats";
import { artifactKindText, artifactMainText, artifactScore, artifactSubText, artifactSubsText, artifactTypeText, ARTIFACT_RANKS } from "../lib/artifacts";
import { rankTone, type StatRank } from "../lib/rankings";
import { type EquipUsage } from "../lib/usage";
import { useArtifactRank, useRankIndex, useRuneRank } from "./RankProvider";
import { tickInfo } from "../lib/optimizer";

export const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString("en-US") : "—");
export const pct = (n: number) => `${Math.round(n * 10) / 10}%`;

export const ICON_BASE = "https://swarfarm.com/static/herders/images/monsters/";

export function MonsterIcon({ id, size = 44, className = "" }: { id: number; size?: number; className?: string }) {
  const m = monsterOf(id);
  const [err, setErr] = useState(false);
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.22) };
  if (!m || err) {
    return (
      <div
        style={style}
        className={`mon-icon ring-${m?.el ?? 1} ${className}`}
        title={m?.name}
      >
        <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", fontWeight: 800, color: "#8b9cc0", fontSize: size * 0.38 }}>
          {(m?.name ?? "?").slice(0, 1)}
        </div>
      </div>
    );
  }
  return (
    <img
      src={ICON_BASE + m.icon}
      alt={m.name}
      title={m.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setErr(true)}
      style={style}
      className={`mon-icon ring-${m.el} ${className}`}
    />
  );
}

export function ElementTag({ el }: { el: number }) {
  const e = ELEMENTS[el as 1 | 2 | 3 | 4 | 5];
  if (!e) return null;
  return <span className={`el-${el}`} style={{ fontWeight: 700, fontSize: 11.5 }}>{e.name}</span>;
}

export function TickBadge({ spd, rta = false }: { spd: number; rta?: boolean }) {
  const info = tickInfo(spd, rta);
  return (
    <span className="tick-badge" title={`戰鬥 ${spd} 速度 → Tick ${info.tick}`}>
      T{Number.isFinite(info.tick) ? info.tick : "—"}
    </span>
  );
}

export function StatGrid({ stats, compact = false }: { stats: Stats; compact?: boolean }) {
  const items: [string, string][] = [
    ["HP", fmt(stats.hp)],
    ["攻", fmt(stats.atk)],
    ["防", fmt(stats.def)],
    ["速", fmt(stats.panelSpd ?? stats.spd)],
    ["暴", `${stats.cr}%`],
    ["暴傷", `${stats.cd}%`],
    ["命", `${stats.acc}%`],
    ["抗", `${stats.res}%`],
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: compact ? "repeat(4, 1fr)" : "repeat(4, 1fr)", gap: compact ? 6 : 8 }}>
      {items.map(([k, v]) => (
        <div key={k} style={{ background: "rgba(11,17,32,.55)", border: "1px solid var(--line-soft)", borderRadius: 8, padding: compact ? "4px 7px" : "6px 9px" }}>
          <div style={{ fontSize: 10, color: "var(--muted-2)", fontWeight: 700, letterSpacing: ".04em" }}>{k}</div>
          <div className="mono" style={{ fontWeight: 700, fontSize: compact ? 12 : 13 }}>{v}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * 屬性列：一行一項，與遊戲內魔靈資訊面板相同。
 * 體力 / 攻擊力 / 防禦力 / 攻擊速度顯示「基礎（白）＋加成（綠）」，
 * 暴擊率 / 暴傷 / 抵抗 / 命中顯示總值。
 * `extra` 可追加 EHP、技能傷害等不是面板原生欄位的數值（一行一項）。
 */
export function StatRows({
  stats,
  base,
  extra = [],
  className = "",
}: {
  stats: Stats;
  base?: BaseStats;
  extra?: { label: string; value: ReactNode }[];
  className?: string;
}) {
  const rows: { label: string; base?: number; value: number; percent?: boolean }[] = [
    { label: "體力", base: base?.hp, value: stats.hp },
    { label: "攻擊力", base: base?.atk, value: stats.atk },
    { label: "防禦力", base: base?.def, value: stats.def },
    { label: "攻擊速度", base: base?.spd, value: stats.panelSpd ?? stats.spd },
    { label: "暴擊率", value: stats.cr, percent: true },
    { label: "暴擊傷害", value: stats.cd, percent: true },
    { label: "效果抵抗", value: stats.res, percent: true },
    { label: "效果命中", value: stats.acc, percent: true },
  ];
  const num = (v: number) => Math.round(v * 10) / 10;

  return (
    <div className={`mon-panel-stats ${className}`.trim()}>
      {rows.map((r) => {
        const diff = r.base == null ? 0 : r.value - r.base;
        return (
          <div key={r.label} className="mon-row">
            <span className="k">{r.label}</span>
            <span className="v">
              {r.percent ? (
                <span className="base">{num(r.value)}%</span>
              ) : r.base == null ? (
                <span className="base">{fmt(r.value)}</span>
              ) : (
                <>
                  <span className="base">{fmt(r.base)}</span>
                  {diff > 0 && <span className="add">+{fmt(diff)}</span>}
                </>
              )}
            </span>
          </div>
        );
      })}
      {extra.map((e) => (
        <div key={e.label} className="mon-row">
          <span className="k">{e.label}</span>
          <span className="v">{e.value}</span>
        </div>
      ))}
    </div>
  );
}

/** 屬性圖示（與遊戲面板的屬性徽章對應） */
const EL_ICON = { 1: Droplet, 2: Flame, 3: Wind, 4: Sun, 5: Moon } as const;

/**
 * 魔靈資料面板：仿遊戲內魔靈資訊畫面。
 * 體力／攻擊力／防禦力／攻擊速度顯示「基礎（白）＋加成（綠）」，
 * 暴擊率／暴傷／抵抗／命中顯示總值。
 */
export function MonsterPanel({
  monster,
  base,
  stats,
  stars = 6,
  level = 40,
  artifacts = [],
  compact = false,
  badge,
  name,
}: {
  monster: Monster;
  /** 星級 / 等級換算後的基礎值；省略時只顯示總值 */
  base?: BaseStats;
  stats: Stats;
  stars?: number;
  level?: number;
  /** 已裝備神器（魔礦），顯示在「魔礦效果」內 */
  artifacts?: Artifact[];
  compact?: boolean;
  /** 標題右側的額外資訊（例如 Tick 徽章） */
  badge?: ReactNode;
  /** 自訂顯示名稱（重複魔靈會加上數字），省略時使用圖鑑名稱 */
  name?: string;
}) {
  const Icon = EL_ICON[monster.el as 1 | 2 | 3 | 4 | 5] ?? Droplet;
  const starCount = Math.max(0, Math.min(6, Math.round(stars)));

  return (
    <div className={`mon-panel ${compact ? "compact" : ""}`}>
      <div className="mon-panel-head">
        <div className="mon-portrait">
          <MonsterIcon id={monster.id} size={compact ? 58 : 78} className="mon-portrait-img" />
          <span className={`mon-el-badge el-${monster.el}`} title={ELEMENTS[monster.el as 1]?.name}>
            <Icon size={compact ? 11 : 13} strokeWidth={2.6} />
          </span>
        </div>
        <div className="mon-panel-id">
          <div className="mon-title">
            <Icon size={compact ? 12 : 14} className={`el-${monster.el}`} strokeWidth={2.6} />
            <span className="mon-lv">Lv.{level}</span>
            <span className="mon-name">{name ?? monster.name}</span>
            {badge && <span className="mon-badge">{badge}</span>}
          </div>
          <div className="mon-stars" title={`${starCount} 星`}>{"★".repeat(starCount)}</div>
          <details className="mon-art">
            <summary>
              <span className="mon-art-caret">▾</span>
              <span>魔礦效果</span>
              <span className="mon-art-count">{artifacts.length}/2</span>
            </summary>
            {artifacts.length === 0 ? (
              <div className="mon-art-body tiny dim">沒有裝備神器</div>
            ) : (
              <div className="mon-art-body">
                {artifacts.map((a) => (
                  <div key={a.id} className="mon-art-item">
                    <div className="mon-art-name">{artifactKindText(a)} · {artifactMainText(a)}</div>
                    <div className="mon-art-sub">{artifactSubsText(a) || "—"}</div>
                  </div>
                ))}
              </div>
            )}
          </details>
        </div>
      </div>

      <StatRows stats={stats} base={base} />
    </div>
  );
}

export function statSuffix(t: number): string {
  const meta = STAT_TYPES[t];
  if (!meta) return "";
  return meta.pct || ["cr", "cd", "res", "acc"].includes(meta.key) ? "%" : "";
}

export function statLabel(t: number): string {
  return (STAT_TYPES[t]?.label ?? "?").replace(/%$/, "");
}

export function statText(t: number, v: number): string {
  const meta = STAT_TYPES[t];
  if (!meta) return `${v}`;
  return `${statLabel(t)} +${v}${statSuffix(t)}`;
}

/**
 * 排名徽章：顯示「9/67」＝同組 67 顆有這條屬性、這顆排第 9（1 = 最高）。
 * 前 10% 金色、前 25% 綠色，其餘維持低調色。
 */
export function RankBadge({ rank, title }: { rank: StatRank | null | undefined; title: string }) {
  if (!rank || rank.total < 2) return null;
  const tone = rankTone(rank);
  return (
    <span className={`rank ${tone}`} title={title}>
      {rank.rank}/{rank.total}
    </span>
  );
}

export function RuneCard({
  rune,
  owner,
  onClick,
  selected,
  compact,
  detail,
  locked = false,
  excluded = false,
  onToggleLock,
  onToggleExclude,
  usage,
  children,
  effOverride,
  effNote,
  tags,
}: {
  rune: Rune;
  owner?: string;
  onClick?: () => void;
  selected?: boolean;
  compact?: boolean;
  /** 完整資訊卡：副屬性、固有屬性、符文 ID、原裝備者、效率 */
  detail?: boolean;
  /** 應用程式內的鎖定（不可被其他角色配符使用） */
  locked?: boolean;
  /** 配符時排除 */
  excluded?: boolean;
  onToggleLock?: () => void;
  onToggleExclude?: () => void;
  /** 預設隊 / RTA 使用狀況（不傳則不顯示標籤） */
  usage?: EquipUsage;
  /** 卡片底部的附加內容（例如精煉建議） */
  children?: ReactNode;
  /** 覆寫顯示的效率 %（例如特殊頁面自訂公式） */
  effOverride?: number;
  /** 效率的補充說明（顯示在數值旁） */
  effNote?: string;
  /** 自行分類（標籤）名稱，顯示在卡片上方 */
  tags?: string[];
}) {
  const set = SET_BY_ID[rune.set];
  const gradeClass = rune.grade >= 5 ? "legendary" : rune.grade === 4 ? "hero" : rune.grade === 3 ? "rare" : "";
  const stars = ["", "★", "★★", "★★★", "★★★★", "★★★★★", "★★★★★★"][rune.grade] ?? "";
  const showSubs = !compact || detail;
  const eff = effOverride ?? rune.eff;
  const effMax = Math.max(eff, rune.effMax ?? eff);
  const score = runeScore(rune);
  const rank = useRuneRank(rune.id);
  const rankIndex = useRankIndex();
  const rankNote = rankIndex?.heroGrind ? "（排名假設英雄精煉滿）" : "";
  const poolTitle = `同套裝同號碼（${rune.slot} 號，遠古與一般一起計）共 ${rank?.pool ?? 0} 顆，副屬排名以此為基準`;
  return (
    <div
      className={`rune ${gradeClass} ${detail ? "detail" : ""} ${excluded ? "excluded" : ""} ${locked ? "locked" : ""}`}
      onClick={onClick}
      style={{
        cursor: onClick ? "pointer" : undefined,
        borderColor: selected ? "var(--gold)" : undefined,
        boxShadow: selected ? "0 0 0 2px rgba(242,198,92,.25)" : undefined,
      }}
    >
      <div className="rune-top">
        <div className="rune-set">
          <span className="rune-dot" style={{ background: setColor(rune.set) }} />
          {set?.name ?? `套裝${rune.set}`}
          <span className="rune-pos" title={`符文位置 ${rune.slot}`}>{rune.slot}</span>
          {rune.ancient && <span className="rune-tag">遠古</span>}
          {usage?.deck && <span className="rune-tag usage deck" title="遊戲內預設隊 / 防守隊使用中">預設隊</span>}
          {usage?.rta && <span className="rune-tag usage rta" title="世界競技場（RTA）配裝使用中">RTA</span>}
          {rank && rank.pool > 1 && (
            <span className="rune-tag muted" title={poolTitle}>共 {rank.pool} 顆</span>
          )}
          {rune.locked && <span className="rune-tag muted" title="遊戲內已鎖定">鎖</span>}
          {tags?.map((t) => (
            <span key={t} className="rune-tag tag" title="自行分類">{t}</span>
          ))}
          {locked && <span className="rune-tag gold" title="本機鎖定：不可被其他魔靈配符使用">本機鎖</span>}
          {excluded && <span className="rune-tag red" title="已排除：不會進入配符">排除</span>}
        </div>
        <div className="rune-actions">
          {onToggleLock && (
            <button
              type="button"
              className={`rune-flag ${locked ? "on" : ""}`}
              title={locked ? "解除應用程式鎖定" : "鎖定符文（不可被其他魔靈配符使用）"}
              onClick={(e) => { e.stopPropagation(); onToggleLock(); }}
            >
              {locked ? <Unlock size={11} /> : <Lock size={11} />}
            </button>
          )}
          {onToggleExclude && (
            <button
              type="button"
              className={`rune-flag ${excluded ? "off" : ""}`}
              title={excluded ? "取消排除" : "排除此符文（不進入配符）"}
              onClick={(e) => { e.stopPropagation(); onToggleExclude(); }}
            >
              <Ban size={11} />
            </button>
          )}
          <span className="rune-slot" title="SWOP 符文效率（含精煉；可在符文頁調整權重）">
            {eff.toFixed(1)}%
          </span>
          <span className="rune-slot" title="遊戲內符文分數（副屬性＋固有屬性，含精煉）">
            ◆ {score}
          </span>
          <span className="rune-slot">+{rune.level}</span>
        </div>
      </div>
      <div className="rune-main">{statText(rune.main.t, rune.main.v)}</div>
      {rune.prefix?.t > 0 && (
        <div className="rune-sub rune-prefix">
          <span>
            {statLabel(rune.prefix.t)}
            <span className="dim" style={{ fontSize: 9.5 }}> 固有</span>
          </span>
          <span><b>+{rune.prefix.v}{statSuffix(rune.prefix.t)}</b></span>
        </div>
      )}
      {showSubs &&
        rune.subs.map((s, i) => {
          const subRank = rank?.subs[i];
          return (
            <div className="rune-sub" key={i}>
              <span>
                {statLabel(s.t)}
                {s.gem > 0 && <span className="gem" title="寶石（變換）"> ◆</span>}
              </span>
              <span>
                <b>+{s.v + s.g}{statSuffix(s.t)}</b>
                <RankBadge
                  rank={subRank}
                  title={`${statLabel(s.t).replace(/%$/, "")}：${poolTitle}。其中 ${subRank?.total ?? 0} 顆有這條副屬，這顆排第 ${subRank?.rank ?? 0} 名（數值高至低）${rankNote}。`}
                />
                {s.g > 0 && (
                  <span className="g" title={`實際數值已含精煉 +${s.g}${statSuffix(s.t)}`}>
                    {" "}(含精煉 +{s.g})
                  </span>
                )}
              </span>
            </div>
          );
        })}
      <div className="rune-sub" style={{ marginTop: 2 }}>
        <span className="dim tiny">{stars} +{rune.level}</span>
        {!detail && <span className="dim tiny">{owner ? owner : "未裝備"}</span>}
      </div>
      {detail && (
        <div className="rune-meta">
          <div className="rune-meta-row"><span>符文 ID</span><b className="mono">{rune.id}</b></div>
          <div className="rune-meta-row"><span>原裝備</span><b title={owner || "未裝備"}>{owner || "未裝備"}</b></div>
          <div className="rune-meta-row"><span>遊戲分數</span><b className="gold">◆ {score}</b></div>
          <div className="rune-meta-row">
            <span>效率（SWOP）{effNote ? <span className="dim tiny"> {effNote}</span> : null}</span>
            <b className="gold">{eff.toFixed(1)}%</b>
          </div>
          <div className="rune-meta-row">
            <span>效率上限（+12 前）</span>
            <b title="其餘強化次數都跳最大值時的效率（SWOP Eff.% Max）">{effMax.toFixed(1)}%</b>
          </div>
          <div className="bar" style={{ height: 4 }}><i style={{ width: `${Math.min(100, Math.max(0, eff))}%` }} /></div>
        </div>
      )}
      {children && <div className="rune-extra">{children}</div>}
    </div>
  );
}

/**
 * 符文盤：六張符文卡依遊戲位置排成六角形（與遊戲內符文盤 / SWOP 一致）：
 *
 *        [1]
 *   [6]       [2]
 *   [5]       [3]
 *        [4]
 *
 * 1 號在上、順時針到 6 號；中間留空，看起來就是一顆六芒星。
 * 每張卡本身也會顯示位置號碼，空位顯示號碼與「未裝備」。
 */
export function RuneBoard({
  runes,
  renderRune,
  emptyHint = "未裝備",
}: {
  runes: Rune[];
  renderRune?: (rune: Rune) => ReactNode;
  emptyHint?: string;
}) {
  const bySlot = new Map(runes.map((r) => [r.slot, r]));
  return (
    <div className="rune-hex">
      {[1, 2, 3, 4, 5, 6].map((slot) => {
        const r = bySlot.get(slot);
        return (
          <div key={slot} className="rune-hex-cell" data-slot={slot}>
            {r ? (
              renderRune ? renderRune(r) : <RuneCard rune={r} compact />
            ) : (
              <div className="rune rune-empty">
                <span className="rune-empty-num">{slot}</span>
                <span className="tiny dim">{emptyHint}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const ARTIFACT_EL_COLOR: Record<number, string> = {
  1: "#7fb3ff",
  2: "#ff6b6b",
  3: "#43d98a",
  4: "#f2c65c",
  5: "#b07cff",
  98: "#e879f9",
};

/** 神器卡：屬性 / 類型、+15、主效果、副效果、擁有者 */
export function ArtifactCard({
  artifact,
  owner,
  onClick,
  detail,
  usage,
}: {
  artifact: Artifact;
  owner?: string;
  onClick?: () => void;
  detail?: boolean;
  /** 預設隊 / RTA 使用狀況（不傳則不顯示標籤） */
  usage?: EquipUsage;
}) {
  const rank = artifact.rank;
  const rankClass = rank >= 5 ? "legendary" : rank === 4 ? "hero" : rank === 3 ? "rare" : "";
  const color = artifact.type === 2 ? "#e879f9" : (ARTIFACT_EL_COLOR[artifact.attr] ?? "#8b9cc0");
  const artRank = useArtifactRank(artifact.id);
  const score = artifactScore(artifact);
  const poolTitle = `${artifactTypeText(artifact.type)}（${artifactKindText(artifact)}）· ${artifactMainText(artifact)} 共 ${artRank?.pool ?? 0} 件，副效果排名以此為基準`;
  return (
    <div
      className={`rune artifact ${rankClass} ${detail ? "detail" : ""}`}
      onClick={onClick}
      style={{ cursor: onClick ? "pointer" : undefined }}
    >
      <div className="rune-top">
        <div className="rune-set">
          <span className="rune-dot" style={{ background: color }} />
          {artifactTypeText(artifact.type)}
          <span className="rune-tag">{artifactKindText(artifact)}</span>
          <span className="rune-tag muted" title="神器分數：四條副效果對比各自上限，滿分 200（主效果不計）">分數 {score}</span>
          {usage?.deck && <span className="rune-tag usage deck" title="遊戲內預設隊 / 防守隊使用中">預設隊</span>}
          {usage?.rta && <span className="rune-tag usage rta" title="世界競技場（RTA）配裝使用中">RTA</span>}
          {artRank && artRank.pool > 1 && (
            <span className="rune-tag muted" title={poolTitle}>共 {artRank.pool} 件</span>
          )}
          {artifact.locked && <span className="rune-tag muted" title="已鎖定">鎖</span>}
        </div>
        <span className="rune-slot">+{artifact.level}</span>
      </div>
      <div className="rune-main">{artifactMainText(artifact)}</div>
      {artifact.subs.map((s, i) => {
        const subRank = artRank?.subs[i];
        return (
          <div className="rune-sub" key={i}>
            <span>{artifactSubText(s)}</span>
            <span className="row" style={{ gap: 6, alignItems: "baseline" }}>
              <RankBadge
                rank={subRank}
                title={`${artifactSubText(s)}：${poolTitle}。其中 ${subRank?.total ?? 0} 件有這條副效果，這件排第 ${subRank?.rank ?? 0} 名（數值高至低）。`}
              />
              {s.up && s.up > 0 ? <span className="g" title="此副效果被強化（+3/+6/+9/+12）的次數">強化 {s.up} 次</span> : null}
            </span>
          </div>
        );
      })}
      <div className="rune-sub" style={{ marginTop: 2 }}>
        <span className="dim tiny" title={artifact.acquiredAt ? `取得時間 ${artifact.acquiredAt}` : "舊存檔沒有取得時間"}>
          {ARTIFACT_RANKS[rank] ?? `${rank}★`} · {artifact.stars}★ 原生
          {artifact.acquiredAt ? ` · ${artifact.acquiredAt.slice(0, 10)}` : ""}
        </span>
        {!detail && <span className="dim tiny">{owner || "未裝備"}</span>}
      </div>
      {detail && (
        <div className="rune-meta">
          <div className="rune-meta-row"><span>神器 ID</span><b className="mono">{artifact.id}</b></div>
          <div className="rune-meta-row"><span>類型</span><b>{artifactTypeText(artifact.type)} · {artifactKindText(artifact)}</b></div>
          <div className="rune-meta-row"><span>品質</span><b>{ARTIFACT_RANKS[rank] ?? "—"}</b></div>
          <div className="rune-meta-row"><span>分數</span><b className="gold">{score} / 200</b></div>
          <div className="rune-meta-row"><span>取得時間</span><b className="mono">{artifact.acquiredAt || "—"}</b></div>
          <div className="rune-meta-row"><span>裝備</span><b title={owner || "未裝備"}>{owner || "未裝備"}</b></div>
          <div className="rune-meta-row"><span>效果</span><b title={artifactSubsText(artifact)}>{artifact.subs.length} 條</b></div>
        </div>
      )}
    </div>
  );
}

export function setColor(id: number): string {
  const c: Record<number, string> = {
    1: "#f2c65c", 2: "#7fb3ff", 3: "#43d98a", 4: "#ff9f6b", 5: "#ff6b6b", 6: "#b07cff",
    7: "#8fd6a8", 8: "#ff7a52", 10: "#c084fc", 11: "#ef4444", 13: "#f97316", 14: "#38bdf8",
    15: "#fbbf24", 16: "#60a5fa", 17: "#f472b6", 18: "#94a3b8", 19: "#fb923c", 20: "#4ade80",
    21: "#facc15", 22: "#a78bfa", 23: "#34d399", 24: "#e879f9", 25: "#cbd5e1", 99: "#f8fafc",
  };
  return c[id] ?? "#8b9cc0";
}

/**
 * 數字輸入框：允許先清空再輸入（不會立刻被 0 蓋回去）。
 * 編輯中保留使用者輸入的字串；失焦時才把空白 / 無效值還原成 fallback（預設 min 或 0）並套用上下限。
 */
export function NumberInput({
  value,
  onChange,
  fallback,
  min,
  max,
  step,
  className = "input mono",
  blankZero = false,
  onFocus,
  onBlur,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "min" | "max"> & {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  /** 清空後失焦時要帶入的值（預設 min ?? 0） */
  fallback?: number;
  /** 值為 0 時顯示空白（讓 placeholder 可見，適合「0 = 不限」的欄位） */
  blankZero?: boolean;
}) {
  const display = (n: number) => (Number.isFinite(n) ? (blankZero && n === 0 ? "" : String(n)) : "");
  const [text, setText] = useState(() => display(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(display(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, blankZero]);

  const commit = (raw: string) => {
    let n = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(n)) n = fallback ?? min ?? 0;
    if (min != null) n = Math.max(min, n);
    if (max != null) n = Math.min(max, n);
    setText(blankZero && n === 0 ? "" : String(n));
    if (n !== value) onChange(n);
  };

  return (
    <input
      {...rest}
      type="number"
      className={className}
      value={text}
      min={min}
      max={max}
      step={step}
      onFocus={(e) => {
        focused.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        focused.current = false;
        commit(text);
        onBlur?.(e);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === "") return;
        const n = Number(raw);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  suffix,
  hint,
  fallback,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: string;
  fallback?: number;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <div style={{ position: "relative" }}>
        <NumberInput
          className="input mono"
          value={value}
          onChange={onChange}
          min={min}
          max={max}
          step={step ?? 1}
          fallback={fallback}
        />
        {suffix && (
          <span style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", fontSize: 11, color: "var(--muted-2)" }}>{suffix}</span>
        )}
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Modal({ title, onClose, children, width }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return createPortal(
    <div className="modal-back" onClick={onClose}>
      <div className="modal" style={{ width: width ? Math.min(width, 1200) : undefined }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="card-title">{title}</div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function EmptyState({ icon, title, desc }: { icon: ReactNode; title: string; desc?: string }) {
  return (
    <div className="empty">
      {icon}
      <div style={{ fontWeight: 600, color: "var(--text)" }}>{title}</div>
      {desc && <div className="tiny" style={{ marginTop: 4 }}>{desc}</div>}
    </div>
  );
}
