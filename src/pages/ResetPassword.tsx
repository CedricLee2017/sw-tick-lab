import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, TriangleAlert } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { deriveVerifier } from "../lib/password";

/** 從電郵重設連結進入的「設定新密碼」頁 */
export default function ResetPasswordPage({ token, onExit }: { token: string; onExit: () => void }) {
  const [status, setStatus] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const info = await api.resetPasswordInfo(token);
        if (!alive) return;
        setEmail(info.email);
        setStatus("ready");
      } catch (err) {
        if (!alive) return;
        setError(err instanceof ApiError || err instanceof Error ? err.message : "重設連結無效");
        setStatus("invalid");
      }
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("新密碼至少需要 8 個字元");
    if (password !== confirm) return setError("兩次輸入的新密碼不一致");
    setBusy(true);
    try {
      // 與登入相同：瀏覽器先用 Email 推導 PBKDF2 verifier，伺服器只收 verifier
      const verifier = await deriveVerifier(email, password);
      await api.resetPassword(token, verifier);
      setStatus("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "重設密碼失敗，請再試一次");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="brand-mark login-mark"><KeyRound size={22} /></div>
        <h1>重設密碼</h1>
        <div className="login-sub">SW Tick Lab 會員帳號</div>

        {status === "checking" && <div className="empty" style={{ marginTop: 18 }}>正在檢查重設連結…</div>}

        {status === "invalid" && (
          <>
            <div className="login-error" style={{ marginTop: 16 }}>
              <TriangleAlert size={14} /> <span>{error ?? "重設連結已失效或已過期，請重新申請"}</span>
            </div>
            <button type="button" className="btn btn-primary" style={{ marginTop: 12, width: "100%" }} onClick={onExit}>
              返回登入頁
            </button>
          </>
        )}

        {status === "ready" && (
          <form onSubmit={(e) => void submit(e)} style={{ width: "100%", display: "flex", flexDirection: "column", gap: 9, marginTop: 16, textAlign: "left" }}>
            <div className="tiny dim" style={{ lineHeight: 1.7 }}>
              帳號：<b style={{ color: "var(--text)" }}>{email}</b>
              <br />
              請設定一組新的密碼（至少 8 個字元）。重設後舊密碼會即時失效。
            </div>
            <label className="login-field">
              <span>新密碼</span>
              <div className="login-pw">
                <input
                  className="input"
                  type={reveal ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 8 個字元"
                  autoComplete="new-password"
                  autoFocus
                  required
                  minLength={8}
                />
                <button type="button" className="rune-flag" title={reveal ? "隱藏密碼" : "顯示密碼"} onClick={() => setReveal((v) => !v)}>
                  {reveal ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
            </label>
            <label className="login-field">
              <span>確認新密碼</span>
              <input
                className="input"
                type={reveal ? "text" : "password"}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="再輸入一次"
                autoComplete="new-password"
                required
                minLength={8}
              />
            </label>
            {error && (
              <div className="login-error">
                <TriangleAlert size={13} /> <span>{error}</span>
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy} style={{ marginTop: 4 }}>
              {busy ? "更新中…" : "設定新密碼"}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onExit}>
              返回登入
            </button>
          </form>
        )}

        {status === "done" && (
          <>
            <div className="login-success" style={{ marginTop: 16 }}>
              <CheckCircle2 size={15} /> <span>密碼已成功重設！請使用新密碼登入。</span>
            </div>
            <button type="button" className="btn btn-primary" style={{ marginTop: 12, width: "100%" }} onClick={onExit}>
              前往登入
            </button>
          </>
        )}
      </div>
    </div>
  );
}
