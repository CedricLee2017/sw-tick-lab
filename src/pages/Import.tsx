import { useCallback, useEffect, useRef, useState } from "react";
import {
  UploadCloud, FileJson, Gauge, Wand2, ShieldCheck, Sparkles, BookOpen, ClipboardPaste, Trash2, Zap, CloudDownload, Database, Download, RefreshCw, Timer,
} from "lucide-react";
import { monsterOf, unitLabel, useStore } from "../store";
import { PARSE_VERSION } from "../lib/parse";
import { useSummary } from "../lib/accountStats";
import { useAuth } from "../lib/auth";
import { uploadSave } from "../lib/upload";
import { formatCloudTime, listMyUploads, loadSave, deleteSave, type CloudUpload } from "../lib/cloudSave";
import { Modal, fmt } from "../components/ui";
import { SiteQrCard } from "../components/SiteQr";
import { buildingPct } from "../lib/stats";

const CLOUD_PAGE = 10;

function fileSize(bytes: number): string {
  if (!bytes) return "大小不明";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function ImportPage() {
  const { account, importText, notify, clearAccount, saves, currentSaveId, switchSave, removeSave } = useStore();
  const uploadsEnabled = useAuth((s) => s.config?.uploads ?? false);
  const user = useAuth((s) => s.user);
  const summary = useSummary();
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [cloud, setCloud] = useState<CloudUpload[] | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState<number | null>(null);
  const [cloudDeleting, setCloudDeleting] = useState<number | null>(null);
  const [cloudHasMore, setCloudHasMore] = useState(false);
  const [cloudLoadingMore, setCloudLoadingMore] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 登入後讀取自己的雲端存檔清單（只用來顯示，不會自動覆蓋本機）
  const refreshCloud = useCallback(async (limit = CLOUD_PAGE) => {
    if (!uploadsEnabled || !user) {
      setCloud(null);
      setCloudError(null);
      setCloudHasMore(false);
      return;
    }
    try {
      const list = await listMyUploads(limit);
      setCloud(list);
      setCloudError(null);
      setCloudHasMore(list.length >= limit);
    } catch (err) {
      setCloud([]);
      setCloudHasMore(false);
      setCloudError(err instanceof Error ? err.message : "讀取雲端存檔失敗");
    }
  }, [uploadsEnabled, user]);

  useEffect(() => {
    void refreshCloud();
  }, [refreshCloud, account]);

  const loadMoreCloud = async () => {
    if (!cloud || cloudLoadingMore) return;
    setCloudLoadingMore(true);
    try {
      const list = await listMyUploads(CLOUD_PAGE, cloud.length);
      setCloud((prev) => {
        const seen = new Set((prev ?? []).map((u) => u.id));
        return [...(prev ?? []), ...list.filter((u) => !seen.has(u.id))];
      });
      setCloudHasMore(list.length >= CLOUD_PAGE);
      setCloudError(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "讀取雲端存檔失敗", "err");
    } finally {
      setCloudLoadingMore(false);
    }
  };

  const deleteCloud = async (u: CloudUpload) => {
    if (!confirm(`要永久刪除雲端備份「${u.fileName}」嗎？\n\n此動作無法復原；這台裝置已載入的存檔不受影響。`)) return;
    setCloudDeleting(u.id);
    try {
      await deleteSave(u.id);
      notify(`已刪除雲端備份：${u.fileName}`);
      await refreshCloud(Math.max(CLOUD_PAGE, cloud?.length ?? CLOUD_PAGE));
    } catch (err) {
      notify(err instanceof Error ? err.message : "刪除雲端存檔失敗", "err");
    } finally {
      setCloudDeleting(null);
    }
  };

  const loadCloud = async (id: number) => {
    const item = cloud?.find((u) => u.id === id);
    if (account) {
      const label = item ? `${item.wizard ? `${item.wizard} · ` : ""}${item.fileName}` : "這份雲端存檔";
      if (!confirm(`要用「${label}」取代目前的存檔嗎？\n\n這會蓋掉目前這份存檔在本機的一鍵上符等修改。`)) return;
    }
    setCloudBusy(id);
    setPolicyError(null);
    try {
      const save = await loadSave(id);
      const res = await importText(save.text, save.fileName);
      setWarnings(res.warnings ?? []);
      setError(res.ok ? null : (res.error ?? "匯入失敗"));
      if (res.ok) {
        notify(`已載入雲端存檔：${save.fileName}（${formatCloudTime(save.createdAt)}）`);
      } else {
        notify(res.error ?? "匯入失敗", "err");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "讀取雲端存檔失敗", "err");
    } finally {
      setCloudBusy(null);
    }
  };

  const load = async (text: string, name: string, opts: { demo?: boolean } = {}) => {
    setBusy(true);
    setPolicyError(null);
    const res = await importText(text, name, opts);
    setBusy(false);
    setWarnings(res.warnings ?? []);
    setError(res.ok ? null : (res.error ?? "匯入失敗"));
    if (!res.ok) {
      notify(res.error ?? "匯入失敗", "err");
      return;
    }

    // 登入後自動把原始存檔備份到 R2（示範帳號、或備份尚未開通時略過）
    const acc = useStore.getState().account;
    const auth = useAuth.getState();
    if (acc && !opts.demo && auth.user && auth.config?.uploads) {
      void uploadSave(text, name, {
        wizard: acc.wizard,
        wizardId: acc.wizardId,
        guild: acc.guild,
        monsters: acc.units.length,
        runes: acc.runes.length,
      })
        .then((saved) => {
          if (saved.warning) {
            const message = `已記錄這份存檔：${saved.warning}`;
            setWarnings((prev) =>
              prev.some((w) => w.startsWith("只限公會")) ? prev : [...prev, saved.warning!],
            );
            notify(message, "err");
          } else {
            notify(saved.replaced > 0 ? "已自動備份存檔，並取代同一個遊戲 ID 的舊備份" : "已自動備份存檔");
          }
          void useAuth.getState().refreshUser();
          void refreshCloud();
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : "未知錯誤";
          setPolicyError(message);
          notify(`存檔未上傳：${message}`, "err");
        });
    }
  };

  const copyDiagnostics = async () => {
    if (!account) return;
    const slots: Record<string, number> = {};
    const sets: Record<string, number> = {};
    for (const r of account.runes) {
      slots[r.slot] = (slots[r.slot] ?? 0) + 1;
      sets[r.set] = (sets[r.set] ?? 0) + 1;
    }
    const info = {
      fileName: account.fileName,
      version: account.version,
      units: account.units.length,
      runes: account.runes.length,
      artifacts: account.artifacts.length,
      buildings: account.buildings.length,
      speedTowerLevel: account.buildings.find((b) => b.id === 7)?.level ?? null,
      unknownMasters: [...new Set(account.units.filter((u) => !monsterOf(u.master)).map((u) => u.master))].slice(0, 20),
      slots,
      sets,
      warnings,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(info, null, 2));
      notify("已複製診斷資訊，可貼給我檢查");
    } catch {
      notify("瀏覽器不允許複製，請手動截圖", "err");
    }
  };

  const handleFiles = async (files: FileList | null) => {
    const f = files?.[0];
    // 清空 file input 的值，否則再次選擇「同一個檔名」時瀏覽器不會觸發 change，
    // 使用者會以為已經重新匯入，實際上仍停留在舊存檔（精煉建議等頁面就不會更新）。
    if (inputRef.current) inputRef.current.value = "";
    if (!f) return;
    if (f.size > 60 * 1024 * 1024) return notify("檔案超過 60MB，請確認是純 JSON 存檔", "err");
    try {
      await load(await f.text(), f.name);
    } catch {
      notify("讀取檔案失敗", "err");
    }
  };

  const loadDemo = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}demo-account.json`);
      if (!res.ok) throw new Error();
      await load(await res.text(), "demo-account.json", { demo: true });
      notify("已載入示範帳號，可開始試算");
    } catch {
      notify("找不到示範資料，請先執行 npm run demo", "err");
    } finally {
      setBusy(false);
    }
  };

  const fastest = summary?.topSpeed[0];

  return (
    <>
      <section className="hero">
        <div>
          <span className="chip gold" style={{ marginBottom: 12 }}>
            <Sparkles size={12} /> Speed Tick 先行計算
          </span>
          <h2>
            配符，不只看面板速度<br />
            而是<span>第幾 Tick 出手</span>
          </h2>
          <p style={{ marginTop: 12 }}>
            上傳 SWEX / SWOP 匯出的 JSON，立即分析魔靈、符文與速度分佈。
            配符時直接輸入「我要 Tick 5」，系統會自動把建築、速度隊長技、速度強化與套裝換算成符文速度需求，
            再從你的符文庫找出最佳組合。
          </p>
          <div className="row wrap" style={{ marginTop: 18, gap: 8 }}>
            <span className="chip">速度圖騰 15%</span>
            <span className="chip">隊長技 28%</span>
            <span className="chip">速度強化 30%</span>
            <span className="chip">Tick 5 = 286 速</span>
          </div>
        </div>

        <div className="card card-pad">
          <div
            className={`dropzone ${drag ? "hover" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); void handleFiles(e.dataTransfer.files); }}
            onClick={() => inputRef.current?.click()}
            style={{ cursor: "pointer", padding: "28px 18px" }}
          >
            <div className="dz-icon"><UploadCloud size={26} /></div>
            <div style={{ fontWeight: 700 }}>{busy ? "解析中…" : "拖放 JSON 到這裡"}</div>
            <div className="tiny dim">或點擊選擇檔案 · SWEX / SWOP / sw-tick-lab 格式</div>
            <input ref={inputRef} type="file" accept=".json,application/json" hidden onChange={(e) => void handleFiles(e.target.files)} />
          </div>

          <div className="row between" style={{ marginTop: 12 }}>
            <button className="btn btn-sm btn-ghost" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste size={13} /> 貼上 JSON
            </button>
            <button className="btn btn-sm" onClick={() => void loadDemo()}>
              <Zap size={13} /> 載入示範帳號
            </button>
          </div>

          <div className="row tiny dim" style={{ marginTop: 12, gap: 6 }}>
            <ShieldCheck size={13} />{" "}
            {uploadsEnabled
              ? "解析與計算都在你的瀏覽器完成；登入後匯入的存檔會自動備份一份到 Cloudflare R2（只有管理員能下載）。"
              : "解析與計算都在你的瀏覽器完成，檔案不會離開你的瀏覽器。"}
          </div>
        </div>
      </section>

      {saves.length > 0 && (
        <section className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <Database size={15} /> 已儲存的存檔
              </div>
              <div className="card-sub">
                上傳過的 JSON 都留在這台裝置，之後直接選一份讀取，不用重新上傳。同一個遊戲 ID 會更新原本的存檔；不同帳號即使檔名相同也會分開保存。
              </div>
            </div>
            <span className="chip muted">{saves.length} 份</span>
          </div>
          <div className="card-pad col" style={{ gap: 8 }}>
            {saves.map((s) => {
              const active = s.id === currentSaveId;
              const stale = s.parseVersion !== PARSE_VERSION;
              return (
                <div
                  key={s.id}
                  className="row between wrap"
                  style={{
                    gap: 8,
                    padding: "10px 12px",
                    border: "1px solid var(--line-soft)",
                    borderRadius: 10,
                    background: active ? "rgba(240,190,90,.08)" : "transparent",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <b style={{ fontSize: 13 }}>{s.fileName}</b>
                      {active && <span className="chip gold">使用中</span>}
                      {stale && <span className="chip muted">需重新匯入</span>}
                    </div>
                    <div className="tiny dim" style={{ marginTop: 3 }}>
                      {s.wizard || "未知召喚師"}
                      {s.wizardId ? ` · ID ${s.wizardId}` : ""} · {fmt(s.units)} 魔靈 · {fmt(s.runes)} 符文 · {fmt(s.artifacts)} 神器 ·{" "}
                      {new Date(s.importedAt).toLocaleString("zh-TW")}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={active || stale}
                      onClick={() => void switchSave(s.id)}
                    >
                      {active ? "已載入" : "讀取"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        if (confirm(`要刪除「${s.fileName}」這份存檔嗎？`)) void removeSave(s.id);
                      }}
                    >
                      <Trash2 size={13} /> 刪除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <SiteQrCard />

      {uploadsEnabled && (
        <section className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <CloudDownload size={15} /> 雲端存檔
              </div>
              <div className="card-sub">登入後自動備份；在任何電腦或手機登入，都能看到並載入自己的存檔</div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              {user && cloud && cloud.length > 0 && (
                <span className="chip gold">{cloud.length}{cloudHasMore ? "+" : ""} 筆</span>
              )}
              {user && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={cloudBusy !== null || cloudDeleting !== null}
                  onClick={() => void refreshCloud()}
                >
                  <RefreshCw size={13} /> 重新整理
                </button>
              )}
            </div>
          </div>
          <div className="card-pad">
            {!user ? (
              <div className="tiny dim" style={{ lineHeight: 1.75 }}>
                登入後，匯入的 JSON 會自動備份到雲端；下次登入（包含其他裝置）會自動載回上次的存檔，
                「儲存庫」的配裝與預設隊也會一起還原。
              </div>
            ) : cloudError ? (
              <div className="alert err" style={{ margin: 0 }}>
                <div>{cloudError}</div>
                <button type="button" className="btn btn-sm btn-ghost" style={{ marginTop: 8 }} onClick={() => void refreshCloud()}>
                  <RefreshCw size={13} /> 重試
                </button>
              </div>
            ) : cloud === null ? (
              <div className="tiny dim">讀取雲端存檔中…</div>
            ) : cloud.length === 0 ? (
              <div className="tiny dim" style={{ lineHeight: 1.75 }}>
                這個帳號還沒有雲端存檔。匯入一次 JSON 後會自動備份，下次登入就能自動還原。
              </div>
            ) : (
              <>
                <div className="col" style={{ gap: 8 }}>
                  {cloud.map((u, i) => (
                    <div
                      key={u.id}
                      className="row between wrap"
                      style={{
                        gap: 8,
                        padding: "10px 12px",
                        border: "1px solid var(--line-soft)",
                        borderRadius: 10,
                        background: i === 0 ? "rgba(240,190,90,.07)" : "transparent",
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <b style={{ fontSize: 13 }}>{u.fileName}</b>
                          {i === 0 && <span className="chip gold">最新</span>}
                        </div>
                        <div className="tiny dim" style={{ marginTop: 3 }}>
                          {u.wizard || "未知召喚師"}
                          {u.guild ? ` · 公會 ${u.guild}` : ""} · {formatCloudTime(u.createdAt)} · {u.monsterCount} 魔靈 / {u.runeCount} 符文 · {fileSize(u.size)}
                        </div>
                        {u.reviewStatus === "wrong_guild" && (
                          <div className="tiny" style={{ color: "var(--red)", marginTop: 3 }}>
                            只限公會 -惡魔卡普拉-：{u.reviewNote || "這個存檔的公會不符"}（已記錄給管理員查看）
                          </div>
                        )}
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={cloudBusy !== null || cloudDeleting !== null}
                          onClick={() => void loadCloud(u.id)}
                        >
                          <CloudDownload size={13} /> {cloudBusy === u.id ? "載入中…" : "載入"}
                        </button>
                        <a className="btn btn-sm btn-ghost" href={`/api/uploads/${u.id}`} download={u.fileName} title="下載原始 JSON">
                          <Download size={13} />
                        </a>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          title="刪除雲端備份"
                          disabled={cloudBusy !== null || cloudDeleting !== null}
                          onClick={() => void deleteCloud(u)}
                        >
                          <Trash2 size={13} /> {cloudDeleting === u.id ? "刪除中…" : "刪除"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {cloudHasMore && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ marginTop: 10, width: "100%" }}
                    disabled={cloudLoadingMore || cloudDeleting !== null}
                    onClick={() => void loadMoreCloud()}
                  >
                    {cloudLoadingMore ? "載入中…" : "載入更舊的備份"}
                  </button>
                )}
                <div className="tiny dim" style={{ marginTop: 10, lineHeight: 1.7 }}>
                  清單只包含目前登入帳號自己的備份。本機沒有存檔時，登入後會自動載入最新一筆；已有存檔時按「載入」即可切換。
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {error && (
        <div className="alert err" style={{ marginTop: 14 }}>
          <div style={{ fontWeight: 700 }}>無法匯入</div>
          <div className="tiny" style={{ marginTop: 4 }}>{error}</div>
        </div>
      )}

      {policyError && (
        <div className="alert err" style={{ marginTop: 14 }}>
          <div style={{ fontWeight: 700 }}>存檔限制</div>
          <div className="tiny" style={{ marginTop: 4 }}>{policyError}</div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="alert warn" style={{ marginTop: 14 }}>
          {warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
        </div>
      )}

      {account && (() => {
        const unknown = account.units.filter((u) => !monsterOf(u.master));
        if (unknown.length === 0) return null;
        const ids = [...new Set(unknown.map((u) => u.master))].slice(0, 8);
        return (
          <div className="alert warn" style={{ marginTop: 14 }}>
            有 {unknown.length} 隻魔靈不在內建圖鑑中（master id：{ids.join("、")}）。
            配符仍可使用，但這些魔靈不會顯示名稱與圖示；如果是新魔靈，請通知我更新圖鑑。
          </div>
        );
      })()}

      {account && (
        <section style={{ marginTop: 22 }}>
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">目前載入的存檔</div>
                <div className="card-sub">{account.fileName} · {new Date(account.importedAt).toLocaleString("zh-TW")}{account.wizardId ? ` · ID ${account.wizardId}` : ""}</div>
              </div>
              <div className="row">
                <span className="chip green"><ShieldCheck size={12} /> 本機解析</span>
                <button className="btn btn-sm btn-ghost" onClick={() => void copyDiagnostics()} title="只複製數量與格式資訊，不含符文內容">
                  <ClipboardPaste size={13} /> 複製診斷
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => { if (confirm("確定要取消目前載入的存檔？（已儲存的 JSON 會保留，可在「已儲存的存檔」重新讀取）")) { void clearAccount(); notify("已取消載入存檔"); } }}>
                  <Trash2 size={13} /> 取消載入
                </button>
              </div>
            </div>
            <div className="card-pad">
              <div className="grid g4">
                <Stat k="魔靈數量" v={fmt(account.units.length)} />
                <Stat k="符文數量" v={fmt(account.runes.length)} />
                <Stat k="六星魔靈" v={fmt(account.units.filter((u) => u.stars === 6).length)} />
                <Stat k="速度圖騰" v={(() => {
                  const b = account.buildings.find((x) => x.id === 7);
                  return b ? `${buildingPct(7, b.level)}%` : "未偵測";
                })()} />
              </div>

              <div className="row wrap" style={{ marginTop: 16, gap: 8 }}>
                <a className="btn btn-primary" href="#/optimizer"><Wand2 size={15} /> 開始配符</a>
                <a className="btn" href="#/speedtick"><Timer size={15} /> Speed Tick 計算器</a>
                <span className="dim tiny" style={{ marginLeft: "auto" }}>
                  {fastest ? `目前最快：${unitLabel(fastest.unit)} ${fastest.stats.panelSpd ?? fastest.stats.spd} 面板速（Tick ${fastest.stats.tick}）` : "尚無配符資料"}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      <section style={{ marginTop: 22 }}>
        <div className="grid g3">
          <Feature
            icon={<Gauge size={20} />}
            title="Tick 反推計算"
            desc="選擇魔靈、填入建築與隊長技，輸入目標 Tick，直接算出「符文需要多少速度」。也支援 RTA Tick。"
          />
          <Feature
            icon={<Wand2 size={20} />}
            title="以 Tick 為條件的配符"
            desc="不像其他工具只能設定面板速度。直接指定 Tick 目標 + 體力/命中下限，系統自動換算並找出最佳六件套。"
          />
          <Feature
            icon={<FileJson size={20} />}
            title="完整存檔分析"
            desc="魔靈盒、符文效率、套裝分佈、每隻魔靈的實際速度與 Tick，一鍵匯出配裝清單。"
          />
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div className="card-title">如何使用</div><span className="chip muted">3 步完成</span></div>
        <div className="card-pad grid g3">
          <Step n={1} title="用 SWEX 匯出 JSON" desc="在遊戲內使用 Summoner's War Exporter 攔截資料，匯出成 .json 檔。SWOP 的存檔格式同樣支援。" />
          <Step
            n={2}
            title="拖放到上方"
            desc={
              uploadsEnabled
                ? "解析在瀏覽器完成；登入後會自動備份一份原始 JSON 到 Cloudflare R2。載入後可隨時切換頁面分析。"
                : "檔案只在瀏覽器解析，不會上傳。載入後可隨時切換頁面分析。"
            }
          />
          <Step n={3} title="設定 Tick 目標配符" desc="在配符頁輸入 Tick 5，系統會算出需要 286 總速，並找出能達標的最佳符文組合。" />
        </div>
      </section>

      <p className="tiny dim" style={{ marginTop: 18, textAlign: "center" }}>
        魔靈圖示、基礎數值與技能資料來源：SWARFARM 公開資料 · 本工具與 Com2uS 無關
      </p>

      {pasteOpen && (
        <Modal title="貼上 JSON" onClose={() => setPasteOpen(false)}>
          <textarea
            className="input"
            style={{ minHeight: 240, fontFamily: "ui-monospace, monospace", fontSize: 11.5 }}
            placeholder='{"unit_list": [...], "runes": [...]}'
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={() => setPasteOpen(false)}>取消</button>
            <button
              className="btn btn-primary"
              disabled={!pasteText.trim()}
              onClick={() => { void load(pasteText, "pasted.json"); setPasteOpen(false); setPasteText(""); }}
            >
              解析
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="stat-tile">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
    </div>
  );
}

function Feature({ icon, title, desc }: { icon: React.ReactNode; title: string; desc: string }) {
  return (
    <div className="card card-pad">
      <div style={{ width: 40, height: 40, borderRadius: 12, display: "grid", placeItems: "center", background: "rgba(242,198,92,.1)", color: "var(--gold)", marginBottom: 10 }}>
        {icon}
      </div>
      <div style={{ fontWeight: 700, marginBottom: 5 }}>{title}</div>
      <div className="tiny muted" style={{ lineHeight: 1.7 }}>{desc}</div>
    </div>
  );
}

function Step({ n, title, desc }: { n: number; title: string; desc: string }) {
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
      <div style={{ width: 24, height: 24, borderRadius: 8, background: "rgba(88,166,255,.12)", color: "var(--blue)", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 12, flex: "0 0 24px" }}>{n}</div>
      <div>
        <div style={{ fontWeight: 700, fontSize: 12.5 }}>{title}</div>
        <div className="tiny muted" style={{ marginTop: 2 }}>{desc}</div>
      </div>
    </div>
  );
}
