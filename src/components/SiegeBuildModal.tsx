/** 據點戰進攻隊的符礦快照（由 SWEX 外掛在本人上傳時附上） */
import { useMemo } from "react";
import { MONSTER_MAP } from "../store";
import { parseAccountJSON } from "../lib/parse";
import { baseStats, defaultBonus, setSummary, statsForRunes } from "../lib/stats";
import type { Artifact, Rune } from "../lib/types";
import type { SiegeBuildSnapshot, SiegeBuildUnit } from "../lib/siegeBattleCore";
import { ArtifactCard, Modal, MonsterPanel, RuneBoard, RuneCard } from "./ui";

const SOURCE_TEXT: Record<string, string> = {
  login: "登入封包",
  save: "SWEX 存檔",
  "attack-view": "遊戲內查看進攻隊",
  "defense-view": "遊戲內查看防守隊",
  "battle-start": "戰鬥開始封包",
  "test-deck": "公會測試隊",
  "unit-view": "遊戲內查看魔靈詳情",
};

function snapshotTime(seconds: number): string {
  if (!seconds) return "未知時間";
  return new Date(seconds * 1000).toLocaleString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SiegeBuildModal({
  snapshot,
  entry,
  wizardName,
  onClose,
}: {
  snapshot: SiegeBuildSnapshot;
  entry: SiegeBuildUnit;
  wizardName: string;
  onClose: () => void;
}) {
  const monster = MONSTER_MAP.get(entry.master);

  const account = useMemo(() => {
    if (!entry.unit || typeof entry.unit !== "object") return null;
    const raw = entry.unit as { runes?: unknown[]; artifacts?: unknown[] };
    if ((raw.runes?.length ?? 0) === 0 && (raw.artifacts?.length ?? 0) === 0) return null;
    try {
      return parseAccountJSON(JSON.stringify({ unit_list: [entry.unit] }), "siege-build.json").account;
    } catch {
      return null;
    }
  }, [entry]);

  const unit = account?.units[0] ?? null;

  const runes = useMemo(() => {
    if (!account || !unit) return [] as Rune[];
    const map = new Map(account.runes.map((r) => [r.id, r]));
    return unit.runes.map((id) => map.get(id)).filter((r): r is Rune => Boolean(r));
  }, [account, unit]);

  const artifacts = useMemo(() => {
    if (!account || !unit) return [];
    const map = new Map(account.artifacts.map((a) => [a.id, a]));
    return unit.artifacts.map((id) => map.get(id)).filter((a): a is Artifact => Boolean(a));
  }, [account, unit]);

  const base = monster && unit ? baseStats(monster, unit.stars, unit.level) : null;
  const stats = base ? statsForRunes(base, runes, defaultBonus(), false, true, artifacts) : null;

  const sets = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const rune of runes) counts[rune.set] = (counts[rune.set] ?? 0) + 1;
    return setSummary(counts);
  }, [runes]);

  if (!monster || !unit || !base || !stats) {
    return (
      <Modal title={`符礦快照 · #${entry.master}`} onClose={onClose} width={620}>
        <div className="col" style={{ gap: 10 }}>
          <div className="tiny dim">
            這一筆快照沒有可解析的符文 / 神器資料，或該魔靈在存檔內沒有裝備符文。
          </div>
          <div className="tiny dim">
            魔靈：#{entry.master}
            <br />
            快照：{snapshotTime(snapshot.capturedAt)}（{SOURCE_TEXT[snapshot.source] ?? snapshot.source}）
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`符礦快照 · ${monster.name}`} onClose={onClose} width={860}>
      <div className="col" style={{ gap: 12 }}>
        <div className="row between wrap" style={{ gap: 8 }}>
          <span className="tiny dim">
            玩家：{wizardName || "—"} · 快照：{snapshotTime(snapshot.capturedAt)}（
            {SOURCE_TEXT[snapshot.source] ?? snapshot.source}）
          </span>
          {entry.ambiguous && (
            <span className="chip gold" title="戰鬥紀錄只有魔靈 master id，無法分辨是哪一個副本">
              此魔靈有 {entry.copies ?? 2} 個副本，顯示其中一隻
            </span>
          )}
        </div>

        <MonsterPanel
          monster={monster}
          base={base}
          stats={stats}
          stars={unit.stars}
          level={unit.level}
          artifacts={artifacts}
          name={monster.name}
        />

        <div className="row between wrap" style={{ gap: 8 }}>
          <div className="card-title">符文</div>
          <span className="tiny dim">
            {runes.length}/6 · {sets}
          </span>
        </div>
        {runes.length === 0 ? (
          <div className="empty tiny">這隻魔靈快照裡沒有裝備符文。</div>
        ) : (
          <RuneBoard
            runes={runes}
            renderRune={(rune) => <RuneCard rune={rune} owner={wizardName || monster.name} />}
          />
        )}

        <div className="row between wrap" style={{ gap: 8 }}>
          <div className="card-title">神器</div>
          <span className="tiny dim">{artifacts.length}/2</span>
        </div>
        {artifacts.length === 0 ? (
          <div className="empty tiny">這隻魔靈快照裡沒有裝備神器。</div>
        ) : (
          <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
            {artifacts.map((artifact) => (
              <ArtifactCard key={artifact.id} artifact={artifact} owner={wizardName || monster.name} />
            ))}
          </div>
        )}

        <div className="tiny dim" style={{ lineHeight: 1.7 }}>
          面板以「滿建築」估算，未計入該玩家的公會技能、隊長技或戰鬥 Buff；實際數值可能不同。
          快照可能來自戰鬥開始封包、遊戲內查看隊伍、登入封包或 SWEX 存檔。
        </div>
      </div>
    </Modal>
  );
}
