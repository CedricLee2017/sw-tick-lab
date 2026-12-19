import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { ELEMENTS } from "../lib/constants";
import type { MonsterEntry } from "./MonsterPicker";
import { Modal, MonsterIcon } from "./ui";

const EL_FILTERS = [1, 2, 3, 4, 5];
const EL_COLOR: Record<number, string> = {
  1: "var(--water)",
  2: "var(--fire)",
  3: "var(--wind)",
  4: "var(--light)",
  5: "var(--dark)",
};

/**
 * 「新增 RTA Deck」多選魔靈視窗：最多選 80 隻，建立後取代目前的常用魔靈池與配裝格。
 */
export function RtaDeckNewModal({
  entries,
  favorites,
  initial,
  max,
  defaultName,
  onClose,
  onCreate,
}: {
  entries: MonsterEntry[];
  favorites: number[];
  initial: number[];
  max: number;
  defaultName: string;
  onClose: () => void;
  onCreate: (unitIds: number[], name: string) => void;
}) {
  const [q, setQ] = useState("");
  const [el, setEl] = useState(0);
  const [favOnly, setFavOnly] = useState(false);
  const [name, setName] = useState(defaultName);
  const [selected, setSelected] = useState<Set<number>>(() => new Set(initial));
  const [notice, setNotice] = useState<string | null>(null);
  const favSet = useMemo(() => new Set(favorites), [favorites]);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return entries.filter((e) => {
      const id = Number(e.key);
      const m = e.monster;
      if (favOnly && !favSet.has(id)) return false;
      if (el && m.el !== el) return false;
      if (!term) return true;
      const elName = ELEMENTS[m.el as 1 | 2 | 3 | 4 | 5]?.name ?? "";
      return m.name.toLowerCase().includes(term) || elName.includes(term);
    });
  }, [entries, q, el, favOnly, favSet]);

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setNotice(null);
        return next;
      }
      if (next.size >= max) {
        setNotice(`最多只能選 ${max} 隻魔靈，請先取消其他隻。`);
        return prev;
      }
      next.add(id);
      setNotice(null);
      return next;
    });
  };

  const pickFavorites = () => {
    if (favorites.length === 0) {
      setNotice("這個存檔沒有 RTA 最愛魔靈。");
      return;
    }
    const next = new Set(selected);
    for (const e of entries) {
      const id = Number(e.key);
      if (!favSet.has(id)) continue;
      if (next.size >= max) break;
      next.add(id);
    }
    setSelected(next);
    setNotice(next.size >= max && favorites.length > next.size ? `已加入 RTA 最愛至上限 ${max} 隻。` : null);
  };

  const orderedSelected = entries
    .map((e) => Number(e.key))
    .filter((id) => selected.has(id));

  return (
    <Modal title="新增 RTA Deck" width={980} onClose={onClose}>
      <label className="rta-new-name-field">
        <span>Deck 名稱（建立後也可在卡片上方改名）</span>
        <input
          className="input"
          value={name}
          maxLength={40}
          placeholder="例如：RTA 30 隻核心"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="mp-toolbar">
        <input
          autoFocus
          className="input"
          placeholder="搜尋魔靈名稱（中文或英文，例如 水仙人 / Woosa）…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="mp-filter-row">
          <span className="mp-label">元素</span>
          <button type="button" className={`mp-chip ${el === 0 ? "on" : ""}`} onClick={() => setEl(0)}>
            全部
          </button>
          {EL_FILTERS.map((id) => (
            <button
              key={id}
              type="button"
              className={`mp-chip ${el === id ? "on" : ""}`}
              style={{ color: EL_COLOR[id] }}
              onClick={() => setEl(id)}
            >
              <i className="mp-dot" />
              {ELEMENTS[id as 1].name}
            </button>
          ))}
        </div>
        <div className="mp-filter-row">
          <span className="mp-label">範圍</span>
          <button type="button" className={`mp-chip ${!favOnly ? "on" : ""}`} onClick={() => setFavOnly(false)}>
            全部魔靈
          </button>
          <button type="button" className={`mp-chip ${favOnly ? "on" : ""}`} onClick={() => setFavOnly(true)}>
            只看 RTA 最愛（{favorites.length}）
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ marginLeft: "auto" }}
            onClick={pickFavorites}
          >
            加入全部 RTA 最愛
          </button>
        </div>
      </div>

      <div className="mp-count row between wrap" style={{ gap: 8 }}>
        <span>符合 {list.length} 隻 · 點擊魔靈可選取／取消</span>
        <span className={selected.size >= max ? "gold" : ""}>
          已選 <b>{selected.size}</b> / {max} 隻
        </span>
      </div>
      {notice && <div className="tiny gold" style={{ marginBottom: 6 }}>⚠ {notice}</div>}

      <div className="mp-grid">
        {list.map((e) => {
          const m = e.monster;
          const id = Number(e.key);
          const on = selected.has(id);
          return (
            <button
              key={e.key}
              type="button"
              className={`mp-card ${on ? "rta-new-card-on" : ""}`}
              title={e.title ?? `${m.name} · ${ELEMENTS[m.el as 1]?.name ?? ""} · ${m.nat}★`}
              onClick={() => toggle(id)}
              aria-pressed={on}
            >
              {on && (
                <span className="rta-new-check">
                  <Check size={11} />
                </span>
              )}
              <MonsterIcon id={m.id} size={48} />
              <span className="mp-name">{m.name}</span>
              <span className="mp-meta">
                <span className={`el-${m.el}`}>{ELEMENTS[m.el as 1]?.name}</span> · {m.nat}★
              </span>
              {e.meta && <span className="mp-ext">{e.meta}</span>}
            </button>
          );
        })}
        {list.length === 0 && (
          <div className="empty" style={{ gridColumn: "1 / -1", padding: "30px 16px" }}>
            找不到符合條件的魔靈
          </div>
        )}
      </div>

      <div className="row between wrap" style={{ marginTop: 12, gap: 10 }}>
        <span className="tiny dim">
          建立後會新增一個 RTA Deck（不影響原本的 Deck），可在常用魔靈池卡片上方切換與改名（最多 {max} 隻）；新 Deck 的配裝條件從空白開始。
        </span>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={() => { setSelected(new Set()); setNotice(null); }}>
            清除選取
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selected.size === 0}
            onClick={() => onCreate(orderedSelected, name)}
          >
            <Check size={13} /> 建立 RTA Deck（{selected.size} 隻）
          </button>
        </div>
      </div>
    </Modal>
  );
}
