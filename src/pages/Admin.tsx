import { useCallback, useEffect, useState } from "react";
import { Download, Eye, Loader2, RefreshCw, RotateCcw, Save, Search, ShieldCheck, Trash2, UserCheck, UserX } from "lucide-react";
import { fmt } from "../components/ui";
import { useStore } from "../store";
import { useAuth } from "../lib/auth";
import { DEFAULT_MEMBER_FEATURES, MEMBER_FEATURE_CATALOG, normalizeMemberFeatures } from "../lib/features";
import { REQUIRED_GUILD } from "../lib/uploadPolicy";

interface AdminUser {
  id: number;
  email: string;
  name: string | null;
  role: string;
  status: string;
  bound_wizard_id: number | null;
  created_at: number;
  last_login_at: number | null;
  uploads: number;
}

interface AdminUpload {
  id: number;
  user_id: number;
  email: string;
  file_name: string;
  size: number;
  wizard: string | null;
  guild: string | null;
  monster_count: number | null;
  rune_count: number | null;
  created_at: number;
  source_time: number | null;
  review_status: string | null;
  review_note: string | null;
}

const when = (seconds: number | null) => (seconds ? new Date(seconds * 1000).toLocaleString("zh-TW") : "—");

/** 舊資料的 wizard 曾用 encodeURIComponent 傳送，顯示前先解碼。 */
function displayWizard(raw: string | null): string {
  if (!raw) return "";
  if (/%[0-9A-Fa-f]{2}/.test(raw)) {
    try {
      return decodeURIComponent(raw);
    } catch {
      /* 不是合法的編碼字串，直接顯示原值 */
    }
  }
  return raw;
}

function sizeText(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(path, { credentials: "same-origin", ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

export default function AdminPage() {
  const notify = useStore((s) => s.notify);
  const user = useAuth((s) => s.user);
  const setConfig = useAuth((s) => s.setConfig);
  const [tab, setTab] = useState<"users" | "uploads" | "features">("users");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [uploads, setUploads] = useState<AdminUpload[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [totalUploads, setTotalUploads] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [missingGuild, setMissingGuild] = useState(0);
  const [backfilling, setBackfilling] = useState(false);
  const [featureSaved, setFeatureSaved] = useState<string[]>([...DEFAULT_MEMBER_FEATURES]);
  const [featureDraft, setFeatureDraft] = useState<string[]>([...DEFAULT_MEMBER_FEATURES]);
  const [featureDefaults, setFeatureDefaults] = useState<string[]>([...DEFAULT_MEMBER_FEATURES]);
  const [savingFeatures, setSavingFeatures] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async (query: string) => {
    const data = await adminFetch<{ users: AdminUser[]; total: number }>(
      `/api/admin/users?limit=100&q=${encodeURIComponent(query)}`,
    );
    setUsers(data.users);
    setTotalUsers(data.total);
  }, []);

  const loadUploads = useCallback(async () => {
    const data = await adminFetch<{ uploads: AdminUpload[]; total: number; totalBytes: number; missingGuild: number }>(
      "/api/admin/uploads?limit=100",
    );
    setUploads(data.uploads);
    setTotalUploads(data.total);
    setTotalBytes(data.totalBytes);
    setMissingGuild(data.missingGuild ?? 0);
  }, []);

  const loadFeatures = useCallback(async () => {
    const data = await adminFetch<{ features: string[]; defaults: string[]; available: string[] }>(
      "/api/admin/features",
    );
    const features = normalizeMemberFeatures(data.features);
    const defaults = normalizeMemberFeatures(data.defaults);
    setFeatureSaved(features);
    setFeatureDraft(features);
    setFeatureDefaults(defaults);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === "users") await loadUsers(q);
      else if (tab === "uploads") await loadUploads();
      else await loadFeatures();
    } catch (err) {
      setError(err instanceof Error ? err.message : "讀取失敗");
    } finally {
      setLoading(false);
    }
  }, [tab, q, loadUsers, loadUploads, loadFeatures]);

  useEffect(() => {
    if (!user?.isAdmin) return;
    void refresh();
  }, [refresh, user?.id, user?.isAdmin]);

  if (!user?.isAdmin) {
    return (
      <div className="card card-pad" style={{ maxWidth: 420, margin: "40px auto", textAlign: "center" }}>
        <div className="card-title">需要管理員權限</div>
        <div className="tiny dim" style={{ marginTop: 6 }}>請用管理員帳號登入後再開啟這個頁面。</div>
      </div>
    );
  }

  const patchUser = async (id: number, body: { status?: string; role?: string; resetGameId?: boolean }) => {
    try {
      await adminFetch(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      notify("已更新會員");
      await loadUsers(q);
    } catch (err) {
      notify(err instanceof Error ? err.message : "更新失敗", "err");
    }
  };

  const saveFeatures = async () => {
    setSavingFeatures(true);
    try {
      const res = await adminFetch<{ ok: true; features: string[] }>("/api/admin/features", {
        method: "PUT",
        body: JSON.stringify({ features: featureDraft }),
      });
      const saved = normalizeMemberFeatures(res.features);
      setFeatureSaved(saved);
      setFeatureDraft(saved);
      const cur = useAuth.getState().config;
      if (cur) setConfig({ ...cur, memberFeatures: saved });
      notify("已更新會員功能開放設定");
    } catch (err) {
      notify(err instanceof Error ? err.message : "儲存失敗", "err");
    } finally {
      setSavingFeatures(false);
    }
  };

  const featureDirty =
    [...featureDraft].sort().join(",") !== [...featureSaved].sort().join(",");

  const removeUpload = async (item: AdminUpload) => {
    const label = displayWizard(item.wizard) || item.file_name;
    if (!confirm(`確定要刪除「${label}」？刪除後無法復原。`)) return;
    try {
      const res = await fetch(`/api/admin/uploads/${item.id}`, { method: "DELETE", credentials: "same-origin" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      notify("已刪除存檔");
      await loadUploads();
    } catch (err) {
      notify(err instanceof Error ? err.message : "刪除失敗", "err");
    }
  };

  const backfillGuilds = async () => {
    setBackfilling(true);
    try {
      const res = await adminFetch<{ updated: number; remaining: number }>("/api/admin/backfill-guilds", {
        method: "POST",
        body: JSON.stringify({ limit: 10 }),
      });
      notify(
        res.remaining > 0
          ? `已補上 ${res.updated} 筆公會名稱，還有 ${res.remaining} 筆可再按一次`
          : `已補上 ${res.updated} 筆公會名稱`,
      );
      await loadUploads();
    } catch (err) {
      notify(err instanceof Error ? err.message : "補齊公會名稱失敗", "err");
    } finally {
      setBackfilling(false);
    }
  };

  return (
    <>
      <div className="row between wrap" style={{ gap: 10, marginBottom: 14 }}>
        <div>
          <div className="card-title row" style={{ gap: 7 }}>
            <ShieldCheck size={15} className="gold" /> 管理後台
          </div>
          <div className="card-sub">會員角色（會員／管理員）、上傳紀錄、容量與會員功能開放設定；只有管理員能看到這個頁面。</div>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void refresh()} disabled={loading}>
          {loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} 重新整理
        </button>
      </div>

      <div className="grid g3">
        <div className="card card-pad">
          <div className="tiny dim">會員數</div>
          <div className="mono" style={{ fontSize: 28, fontWeight: 800 }}>{fmt(totalUsers)}</div>
        </div>
        <div className="card card-pad">
          <div className="tiny dim">存檔數</div>
          <div className="mono" style={{ fontSize: 28, fontWeight: 800 }}>{fmt(totalUploads)}</div>
        </div>
        <div className="card card-pad">
          <div className="tiny dim">R2 已用容量</div>
          <div className="mono" style={{ fontSize: 28, fontWeight: 800 }}>{sizeText(totalBytes)}</div>
          <div className="tiny dim">免費額度 10 GB／月</div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div className="tabs">
            <button type="button" className={`tab ${tab === "users" ? "active" : ""}`} onClick={() => setTab("users")}>
              會員
            </button>
            <button type="button" className={`tab ${tab === "uploads" ? "active" : ""}`} onClick={() => setTab("uploads")}>
              上傳紀錄
            </button>
            <button type="button" className={`tab ${tab === "features" ? "active" : ""}`} onClick={() => setTab("features")}>
              功能開放
            </button>
          </div>
          {tab === "users" && (
            <div className="row" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 6, alignItems: "center" }}>
                <Search size={13} className="dim" />
                <input
                  className="input"
                  style={{ width: 220 }}
                  placeholder="搜尋 Email 或名稱"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>
          )}
          {tab === "uploads" && missingGuild > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              title="讀取舊存檔的原始 JSON，補上公會名稱"
              onClick={() => void backfillGuilds()}
              disabled={backfilling}
            >
              {backfilling ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              補抓公會名稱（{missingGuild}）
            </button>
          )}
        </div>

        {error && (
          <div className="card-pad tiny" style={{ color: "var(--red)" }}>{error}</div>
        )}

        {tab === "features" ? (
          <div className="card-pad">
            <div className="row between wrap" style={{ gap: 10 }}>
              <div className="tiny dim" style={{ lineHeight: 1.8, maxWidth: 760 }}>
                勾選一般會員（非管理員）可以使用的頁面；管理員一律可以使用全部頁面，也只有管理員能看到「後台」。
                「匯入」與「設定」是核心頁面，永遠開放，不在此清單內。儲存後會員重新整理頁面就會套用新的開放清單。
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setFeatureDraft(MEMBER_FEATURE_CATALOG.map((f) => f.key))}
                >
                  全選
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFeatureDraft([])}>
                  全部取消
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setFeatureDraft([...featureDefaults])}
                >
                  <RotateCcw size={12} /> 重設預設
                </button>
              </div>
            </div>

            <div className="feature-toggle-grid">
              {MEMBER_FEATURE_CATALOG.map((f) => {
                const on = featureDraft.includes(f.key);
                return (
                  <label key={f.key} className={`feature-toggle ${on ? "on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setFeatureDraft((prev) =>
                          prev.includes(f.key) ? prev.filter((k) => k !== f.key) : [...prev, f.key],
                        )
                      }
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{f.label}</div>
                      <div className="tiny dim">{f.desc}</div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="row between wrap" style={{ gap: 8, marginTop: 14 }}>
              <span className="tiny dim">
                {featureDirty
                  ? "有尚未儲存的變更"
                  : `目前已開放 ${featureSaved.length} / ${MEMBER_FEATURE_CATALOG.length} 個會員頁面`}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={savingFeatures || !featureDirty}
                onClick={() => void saveFeatures()}
              >
                {savingFeatures ? <Loader2 size={13} className="spin" /> : <Save size={13} />} 儲存功能開放設定
              </button>
            </div>
          </div>
        ) : tab === "users" ? (
          <div className="scroll-y" style={{ maxHeight: 620 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>名稱</th>
                  <th>角色</th>
                  <th>綁定遊戲 ID</th>
                  <th>狀態</th>
                  <th className="num">存檔</th>
                  <th>註冊</th>
                  <th>最後登入</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.email}</td>
                    <td className="dim">{u.name || "—"}</td>
                    <td>
                      <span className={`chip ${u.role === "admin" ? "gold" : "muted"}`}>{u.role === "admin" ? "管理員" : "會員"}</span>
                    </td>
                    <td>
                      {u.bound_wizard_id ? (
                        <div className="row" style={{ gap: 4 }}>
                          <span className="mono">{u.bound_wizard_id}</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost btn-icon"
                            title="解除遊戲 ID 綁定（讓會員可以重新綁定自己的存檔）"
                            onClick={() => {
                              if (confirm(`要解除 ${u.email} 的遊戲 ID（${u.bound_wizard_id}）綁定嗎？`)) {
                                void patchUser(u.id, { resetGameId: true });
                              }
                            }}
                          >
                            <RotateCcw size={12} />
                          </button>
                        </div>
                      ) : (
                        <span className="dim tiny">未綁定</span>
                      )}
                    </td>
                    <td>
                      <span className={`chip ${u.status === "active" ? "green" : "red"}`}>{u.status === "active" ? "正常" : "已停用"}</span>
                    </td>
                    <td className="num mono">{u.uploads}</td>
                    <td className="tiny dim">{when(u.created_at)}</td>
                    <td className="tiny dim">{when(u.last_login_at)}</td>
                    <td className="num">
                      <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-icon"
                          title={u.role === "admin" ? "取消管理員" : "設為管理員"}
                          onClick={() => void patchUser(u.id, { role: u.role === "admin" ? "user" : "admin" })}
                        >
                          <ShieldCheck size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-icon"
                          title={u.status === "active" ? "停用帳號" : "啟用帳號"}
                          onClick={() => void patchUser(u.id, { status: u.status === "active" ? "disabled" : "active" })}
                        >
                          {u.status === "active" ? <UserX size={13} /> : <UserCheck size={13} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && !loading && (
                  <tr><td colSpan={9} className="tiny dim" style={{ textAlign: "center", padding: 18 }}>沒有資料</td></tr>
                )}
              </tbody>
            </table>
            {totalUsers > users.length && (
              <div className="tiny dim" style={{ padding: "8px 12px" }}>只顯示前 {users.length} 筆（共 {totalUsers} 筆）</div>
            )}
          </div>
        ) : (
          <div className="scroll-y" style={{ maxHeight: 620 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>上傳時間</th>
                  <th>會員</th>
                  <th>玩家（遊戲 ID）</th>
                  <th>公會</th>
                  <th>存檔檔名</th>
                  <th>存檔時間</th>
                  <th>狀態</th>
                  <th className="num">大小</th>
                  <th className="num">魔靈</th>
                  <th className="num">符文</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {uploads.map((up) => (
                  <tr key={up.id}>
                    <td className="tiny dim">{when(up.created_at)}</td>
                    <td>{up.email}</td>
                    <td style={{ fontWeight: 600 }}>
                      {displayWizard(up.wizard) || <span className="dim">—</span>}
                    </td>
                    <td>{up.guild?.trim() || <span className="dim">—</span>}</td>
                    <td className="mono tiny dim" style={{ fontSize: 11.5 }}>{up.file_name}</td>
                    <td className="tiny dim">{when(up.source_time)}</td>
                    <td>
                      {up.review_status === "wrong_guild" ? (
                        <div>
                          <span className="chip red">公會不符</span>
                          <div className="tiny dim" style={{ marginTop: 2, maxWidth: 220 }}>
                            {up.review_note || `只限公會 ${REQUIRED_GUILD}`}
                          </div>
                        </div>
                      ) : (
                        <span className="chip green">正常</span>
                      )}
                    </td>
                    <td className="num mono">{sizeText(up.size)}</td>
                    <td className="num mono">{up.monster_count ?? "—"}</td>
                    <td className="num mono">{up.rune_count ?? "—"}</td>
                    <td className="num">
                      <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                        <a
                          className="btn btn-sm btn-ghost btn-icon"
                          href={`/api/admin/uploads/${up.id}/download?inline=1`}
                          target="_blank"
                          rel="noreferrer"
                          title="查看原始 JSON"
                        >
                          <Eye size={13} />
                        </a>
                        <a
                          className="btn btn-sm btn-ghost btn-icon"
                          href={`/api/admin/uploads/${up.id}/download`}
                          title="下載原始 JSON"
                        >
                          <Download size={13} />
                        </a>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-icon"
                          title="刪除"
                          onClick={() => void removeUpload(up)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {uploads.length === 0 && !loading && (
                  <tr><td colSpan={11} className="tiny dim" style={{ textAlign: "center", padding: 18 }}>還沒有上傳紀錄</td></tr>
                )}
              </tbody>
            </table>
            {totalUploads > uploads.length && (
              <div className="tiny dim" style={{ padding: "8px 12px" }}>只顯示前 {uploads.length} 筆（共 {totalUploads} 筆）</div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
