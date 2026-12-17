import { useState } from "react";
import { Check, Trash2 } from "lucide-react";
import { RUNE_SETS, SET_BY_ID, STAT_META, type StatKey } from "../lib/constants";
import { RTA_MAIN_OPTIONS } from "../lib/rtaDeck";
import {
  cleanRtaUnitWish,
  createEmptyRtaWish,
  RTA_WISH_STAT_KEYS,
  RTA_WISH_STAT_LABEL,
  rtaWishHasRequirements,
  rtaWishMainSummary,
  rtaWishSetSummary,
  type RtaUnitWish,
  type RtaWishMode,
} from "../lib/rtaWish";
import { NumberInput } from "./ui";

const FOUR_SETS = RUNE_SETS.filter((s) => s.pieces === 4);
const TWO_SETS = RUNE_SETS.filter((s) => s.pieces === 2 && s.id !== 25 && s.id !== 99);

/** 副屬性權重列：常見的 8 項（體／攻／防只計百分比副屬性） */
const SUB_KEYS: StatKey[] = ["spd", "cr", "cd", "atk", "hp", "def", "acc", "res"];

function cloneWish(wish: RtaUnitWish): RtaUnitWish {
  return {
    ...wish,
    mains: { 2: [...wish.mains[2]], 4: [...wish.mains[4]], 6: [...wish.mains[6]] },
    subWeights: { ...wish.subWeights },
    min: { ...wish.min },
  };
}

function subStatLabel(key: StatKey): string {
  if (key === "hp") return "體力%";
  if (key === "atk") return "攻擊%";
  if (key === "def") return "防禦%";
  return RTA_WISH_STAT_LABEL[key];
}

/**
 * 單隻魔靈的配裝條件表單（放在點擊魔靈圖示打開的視窗裡）。
 * 內容：符文組合 / 2、4、6 主屬性 / 副屬性權重 1–3 / 面板下限。
 */
export function RtaWishForm({
  initialWish,
  onSave,
  onClear,
}: {
  initialWish: RtaUnitWish | undefined;
  onSave: (wish: RtaUnitWish) => void;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState<RtaUnitWish>(() => cloneWish(initialWish ?? createEmptyRtaWish()));
  const [notice, setNotice] = useState<string | null>(null);

  const patch = (next: Partial<RtaUnitWish>) => {
    setDraft((prev) => ({ ...prev, ...next }));
    setNotice(null);
  };
  const setMode = (mode: RtaWishMode) => patch({ mode });
  const setSet4 = (value: number) => patch({ set4: value });
  const setSet2 = (value: number) => patch({ set2: value });
  const setSet2b = (value: number) => patch({ set2b: value });
  const setSet2c = (value: number) => patch({ set2c: value });

  const setMain = (slot: 2 | 4 | 6, index: 0 | 1, value: number) => {
    const list = draft.mains[slot];
    const first = list[0] ?? 0;
    const second = list[1] ?? 0;
    let next: number[];
    if (index === 0) {
      if (value === 0) next = second ? [second] : [];
      else next = second && second !== value ? [value, second] : [value];
    } else if (value === 0 || value === first) {
      next = first ? [first] : [];
    } else {
      next = first ? [first, value] : [value];
    }
    patch({ mains: { ...draft.mains, [slot]: next } });
  };

  const setSubWeight = (key: StatKey, value: number) => {
    const v = Math.max(0, Math.min(3, Math.round(Number(value) || 0)));
    const subWeights = { ...draft.subWeights };
    if (v > 0) subWeights[key] = v;
    else delete subWeights[key];
    patch({ subWeights });
  };

  const setMin = (key: StatKey, value: number) => {
    const v = Math.max(0, Math.round(Number(value) || 0));
    const min = { ...draft.min };
    if (v > 0) min[key] = v;
    else delete min[key];
    patch({ min });
  };

  const save = () => {
    const cleaned = cleanRtaUnitWish(draft);
    if (!cleaned || !rtaWishHasRequirements(cleaned)) {
      setNotice("尚未設定任何條件（請至少選套裝／主屬性／副屬性權重／面板下限其中一項）。");
      return;
    }
    onSave(cleaned);
  };

  const clear = () => {
    setDraft(createEmptyRtaWish());
    setNotice(null);
    onClear();
  };

  const canClear = rtaWishHasRequirements(draft) || (initialWish ? rtaWishHasRequirements(initialWish) : false);

  return (
    <div className="col rta-wish-form" style={{ gap: 14 }}>
      <div className="row wrap between" style={{ gap: 8 }}>
        <label className="row tiny" style={{ gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
          />
          納入「計算」（取消勾選＝這隻暫時不參與，條件仍會保留）
        </label>
        <span className="chip muted">{rtaWishSetSummary(draft)}</span>
      </div>

      <div className="rta-wish-section">
        <div className="card-title" style={{ fontSize: 13 }}>符文組合</div>
        <div className="tabs" style={{ width: "fit-content", margin: "6px 0 8px" }}>
          <button type="button" className={`tab ${draft.mode === "4+2" ? "active" : ""}`} onClick={() => setMode("4+2")}>
            4 件套 + 2 件套
          </button>
          <button
            type="button"
            className={`tab ${draft.mode === "2+2+2" ? "active" : ""}`}
            onClick={() => setMode("2+2+2")}
            title="三個 2 件套，可重複（例如三意志）"
          >
            三個 2 件套（可重複，例如三意志）
          </button>
        </div>
        {draft.mode === "4+2" ? (
          <div className="rta-wish-grid2">
            <label className="field">
              <span>4 件套</span>
              <select className="select" value={draft.set4} onChange={(e) => setSet4(Number(e.target.value))}>
                <option value={0}>不限</option>
                {FOUR_SETS.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>2 件套</span>
              <select className="select" value={draft.set2} onChange={(e) => setSet2(Number(e.target.value))}>
                <option value={0}>不限</option>
                {TWO_SETS.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="rta-wish-grid3">
            {([
              [0, draft.set2, setSet2],
              [1, draft.set2b, setSet2b],
              [2, draft.set2c, setSet2c],
            ] as const).map(([i, value, setter]) => (
              <label key={i} className="field">
                <span>2 件套 {String.fromCharCode(65 + i)}</span>
                <select className="select" value={value} onChange={(e) => setter(Number(e.target.value))}>
                  <option value={0}>不限</option>
                  {TWO_SETS.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
        <div className="tiny dim" style={{ marginTop: 5 }}>
          {draft.mode === "4+2"
            ? "例如「暴走 + 意志」＝4 件套選暴走、2 件套選意志；只選 4 件套、2 件套不限也可以。"
            : "三個 2 件套可以選同一種，例如三個都選意志就是三意志（6 件意志）。"}
        </div>
      </div>

      <div className="rta-wish-section">
        <div className="card-title" style={{ fontSize: 13 }}>2 / 4 / 6 號主屬性（每個位置最多 2 個可接受；不限＝任何主屬性）</div>
        <div className="rta-main-grid" style={{ marginTop: 6 }}>
          {([2, 4, 6] as const).map((slot) => {
            const first = draft.mains[slot]?.[0] ?? 0;
            const second = draft.mains[slot]?.[1] ?? 0;
            const options = RTA_MAIN_OPTIONS[slot];
            return (
              <div key={slot} className="rta-main-row">
                <span className="rta-main-label">{slot} 號</span>
                <select
                  className="select"
                  value={first}
                  onChange={(e) => setMain(slot, 0, Number(e.target.value))}
                  title={`${slot} 號主屬性`}
                >
                  {options.map((o) => (
                    <option key={o.v} value={o.v}>{o.v === 0 ? "不限" : o.label}</option>
                  ))}
                </select>
                <select
                  className="select"
                  value={second}
                  onChange={(e) => setMain(slot, 1, Number(e.target.value))}
                  title={`${slot} 號第二可接受主屬性（可選）`}
                >
                  <option value={0}>第二選擇：不限</option>
                  {options.filter((o) => o.v !== 0).map((o) => (
                    <option key={o.v} value={o.v}>{o.label}</option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
        <div className="tiny dim" style={{ marginTop: 5 }}>目前：{rtaWishMainSummary(draft)}</div>
      </div>

      <div className="rta-wish-section">
        <div className="card-title" style={{ fontSize: 13 }}>副屬性權重（0–3）</div>
        <div className="tiny dim" style={{ margin: "4px 0 6px", lineHeight: 1.6 }}>
          0 = 不要求；1–2 = 加分比重（數字越大越優先挑這項副屬性）；3 = <b className="gold">必須</b>：六顆符文至少一顆要帶這個副屬性（含固有屬性；體／攻／防以百分比副屬性計）。
        </div>
        <div className="rta-wish-subgrid">
          {SUB_KEYS.map((key) => (
            <label key={key} className="rta-wish-subfield">
              <span>{subStatLabel(key)}</span>
              <NumberInput
                className="input mono"
                min={0}
                max={3}
                step={1}
                value={draft.subWeights[key] ?? 0}
                onChange={(v) => setSubWeight(key, v)}
                style={{ width: 56 }}
                title="0 = 不要求、1–2 = 加分比重、3 = 必須有這個副屬性"
              />
            </label>
          ))}
        </div>
      </div>

      <div className="rta-wish-section">
        <div className="card-title" style={{ fontSize: 13 }}>面板下限（0 = 不限）</div>
        <div className="tiny dim" style={{ margin: "4px 0 6px" }}>
          以 RTA 面板計算（符文＋神器，不含建築與隊長技）；全部當成必要條件，程式會盡量同時滿足。
        </div>
        <div className="rta-min-grid">
          {RTA_WISH_STAT_KEYS.map((key) => (
            <label key={key} className="rta-min-field">
              <span>{RTA_WISH_STAT_LABEL[key]}{STAT_META[key as StatKey]?.suffix ?? ""}</span>
              <NumberInput
                className="input mono"
                min={0}
                max={key === "hp" || key === "atk" || key === "def" ? 1_000_000 : 100_000}
                value={draft.min[key] ?? 0}
                onChange={(v) => setMin(key, v)}
                placeholder="0"
              />
            </label>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rta-deck-error" role="alert">
          {notice}
        </div>
      )}

      <div className="row between wrap" style={{ gap: 8, borderTop: "1px solid var(--line-soft)", paddingTop: 10 }}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={clear} disabled={!canClear} title="清除這隻魔靈已儲存的配裝條件">
          <Trash2 size={12} /> 清除這隻設定
        </button>
        <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <span className="tiny dim">儲存後，按常用魔靈池卡片上的「計算」就會一起檢查所有已設定魔靈配不配得出來。</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={save}>
            <Check size={13} /> 儲存
          </button>
        </div>
      </div>
    </div>
  );
}
