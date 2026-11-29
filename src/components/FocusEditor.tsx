import { ArrowDown, ArrowUp, Plus, Target, X } from "lucide-react";
import { NumberInput } from "./ui";
import { FOCUS_LIMIT, FOCUS_OPTIONS } from "../lib/optimizer";
import type { FocusEntry } from "../lib/types";
import type { StatKey } from "../lib/constants";

/**
 * 焦點屬性編輯器（一鍵配隊 / RTA Deck 使用）。
 * 最多 5 組；比重越高，該屬性數值高的符文越優先進入候選池。
 * orderable = true 時可調整優先次序（1 = 最優先）：先比第 1 順位，相同再比第 2 順位。
 */
export function FocusEditor({
  value,
  onChange,
  orderable = false,
}: {
  value: FocusEntry[];
  onChange: (v: FocusEntry[]) => void;
  orderable?: boolean;
}) {
  const used = new Set(value.map((f) => f.key));
  const total = value.reduce((s, f) => s + f.weight, 0);
  /** 有 rank 或可排序時，統一補上 1..n 的優先次序 */
  const ranked = orderable || value.some((f) => f.rank != null);

  const add = () => {
    const next = FOCUS_OPTIONS.find((o) => !used.has(o.key));
    if (!next) return;
    const entry: FocusEntry = { key: next.key, weight: 6 };
    if (ranked) entry.rank = value.length + 1;
    onChange([...value, entry]);
  };

  const move = (index: number, delta: number) => {
    const to = Math.max(0, Math.min(value.length - 1, index + delta));
    if (to === index) return;
    const next = [...value];
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved);
    onChange(next.map((f, i) => ({ ...f, rank: i + 1 })));
  };

  const list = ranked ? value.map((f, i) => ({ ...f, rank: i + 1 })) : value;

  return (
    <div className="focus-panel" style={{ marginTop: 10 }}>
      <div className="row between" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <Target size={13} className="gold" />
          <span className="focus-title">焦點屬性</span>
          <span className="tiny dim">{value.length}/{FOCUS_LIMIT}</span>
        </div>
        {value.length > 0 && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange([])}>
            清除
          </button>
        )}
      </div>
      <div className="hint" style={{ lineHeight: 1.5 }}>
        最多 5 組。比重越高，該屬性數值高的符文越優先被選進候選池（1 = 輕微、10 = 最優先）。
        {orderable && " 優先次序用 ↑↓ 調整：先比第 1 順位的屬性，相同再比第 2 順位，依此類推。"}
      </div>
      {list.map((f, i) => (
        <div className={`focus-row ${ranked ? "ranked" : ""}`} key={f.key}>
          {ranked && <span className="focus-rank" title="優先次序（1 = 最優先）">{i + 1}</span>}
          <select
            className="select"
            value={f.key}
            onChange={(e) =>
              onChange(value.map((x, j) => (j === i ? { ...x, key: e.target.value as StatKey } : x)))
            }
          >
            {FOCUS_OPTIONS.map((o) => (
              <option key={o.key} value={o.key} disabled={o.key !== f.key && used.has(o.key)}>
                {o.label}
              </option>
            ))}
          </select>
          <NumberInput
            className="input mono"
            min={1}
            max={10}
            value={f.weight}
            title="比重 1~10"
            onChange={(v) => {
              const w = Math.max(1, Math.min(10, Math.round(v)));
              onChange(value.map((x, j) => (j === i ? { ...x, weight: w } : x)));
            }}
          />
          {ranked && (
            <span className="order-stepper-btns">
              <button
                type="button"
                className="order-step"
                aria-label="提高優先次序"
                title="提高優先次序"
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp size={10} />
              </button>
              <button
                type="button"
                className="order-step"
                aria-label="降低優先次序"
                title="降低優先次序"
                disabled={i === list.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={10} />
              </button>
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon"
            title="移除"
            onClick={() =>
              onChange(value.filter((_, j) => j !== i).map((x, k) => ({ ...x, ...(ranked ? { rank: k + 1 } : {}) })))
            }
          >
            <X size={13} />
          </button>
        </div>
      ))}
      {value.length < FOCUS_LIMIT && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={add} style={{ width: "100%" }}>
          <Plus size={13} /> 新增焦點屬性
        </button>
      )}
      {value.length > 0 && (
        <div className="row between tiny dim">
          <span>比重合計 {total}</span>
          <span>數值愈高 → 愈優先被抽入</span>
        </div>
      )}
    </div>
  );
}
