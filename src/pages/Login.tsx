import { useState, type FormEvent } from "react";
import { CheckCircle2, Eye, EyeOff, ShieldCheck, TriangleAlert } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { InstallAppButton } from "../components/InstallApp";
import { SiteQr } from "../components/SiteQr";

type Mode = "login" | "register" | "forgot";

/** Email + 密碼表單：登入頁與側邊欄的登入彈窗共用 */
export function LoginForm() {
  const { error, signIn, register, config } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [forgotSent, setForgotSent] = useState(false);

  const problem = message ?? error;

  const switchMode = (next: Mode) => {
    setMode(next);
    setMessage(null);
    setForgotSent(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setMessage("Email 格式不正確");
      return;
    }

    if (mode === "forgot") {
      setBusy(true);
      try {
        await api.forgotPassword(email.trim());
        setForgotSent(true);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "寄送失敗，請再試一次");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 8) {
      setMessage("密碼至少需要 8 個字元");
      return;
    }
    if (mode === "register" && password !== confirm) {
      setMessage("兩次輸入的密碼不一致");
      return;
    }

    setBusy(true);
    try {
      if (mode === "login") await signIn(email.trim(), password);
      else await register(email.trim(), name.trim(), password);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "操作失敗，請再試一次");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-form">
      <div className="tabs" style={{ width: "100%", justifyContent: "center", marginBottom: 4 }}>
        <button type="button" className={`tab ${mode === "login" ? "active" : ""}`} onClick={() => switchMode("login")}>
          登入
        </button>
        <button type="button" className={`tab ${mode === "register" ? "active" : ""}`} onClick={() => switchMode("register")}>
          註冊
        </button>
      </div>

      {mode === "forgot" && (
        <div className="login-forgot-title">忘記密碼</div>
      )}

      <form onSubmit={(e) => void submit(e)} style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
        {mode === "register" && (
          <label className="login-field">
            <span>名稱（選填）</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="你的暱稱" maxLength={40} autoComplete="nickname" />
          </label>
        )}

        <label className="login-field">
          <span>Email</span>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setForgotSent(false); }}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </label>

        {mode !== "forgot" && (
          <>
            <label className="login-field">
              <span>密碼</span>
              <div className="login-pw">
                <input
                  className="input"
                  type={reveal ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" ? "至少 8 個字元" : "你的密碼"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  required
                  minLength={8}
                />
                <button type="button" className="rune-flag" title={reveal ? "隱藏密碼" : "顯示密碼"} onClick={() => setReveal((v) => !v)}>
                  {reveal ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
            </label>
            {mode === "login" && (
              <button type="button" className="login-forgot-link" onClick={() => switchMode("forgot")}>
                忘記密碼？
              </button>
            )}
          </>
        )}

        {mode === "register" && (
          <label className="login-field">
            <span>確認密碼</span>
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
        )}

        {mode === "forgot" && (
          <div className="tiny dim" style={{ textAlign: "left", lineHeight: 1.65 }}>
            {config?.passwordReset
              ? "輸入你註冊時使用的 Email，我們會寄出一條 30 分鐘內有效的一次性重設密碼連結。"
              : "系統尚未設定電郵服務，暫時無法自助重設密碼，請聯絡管理員協助。"}
          </div>
        )}

        <button type="submit" className="btn btn-primary" disabled={busy || (mode === "forgot" && (!config?.passwordReset || forgotSent))} style={{ marginTop: 4 }}>
          {busy
            ? "處理中…"
            : mode === "login"
              ? "登入"
              : mode === "register"
                ? "建立帳號"
                : forgotSent
                  ? "已寄出重設連結"
                  : "寄送重設連結"}
        </button>

        {mode === "forgot" && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => switchMode("login")}>
            返回登入
          </button>
        )}
      </form>

      {forgotSent && (
        <div className="login-success">
          <CheckCircle2 size={14} />{" "}
          <span>
            如果 <b>{email.trim()}</b> 已註冊，我們已寄出重設密碼連結到這個信箱。請在 30 分鐘內開啟連結；沒收到可檢查垃圾郵件，或稍後再試。
          </span>
        </div>
      )}

      {problem && (
        <div className="login-error">
          <TriangleAlert size={13} /> <span>{problem}</span>
        </div>
      )}

      <div className="tiny dim login-note">
        <ShieldCheck size={12} />{" "}
        {config?.uploads
          ? "登入後，你匯入的存檔會自動備份到伺服器（Cloudflare R2）；解析與計算仍在你的瀏覽器完成。"
          : "登入只用來辨識會員身分；解析與計算仍在你的瀏覽器完成。"}
      </div>
      {mode === "register" && (
        <div className="tiny dim login-note">
          新註冊帳號預設為「基本方案」；需要完整功能請聯絡管理員開通。
        </div>
      )}
    </div>
  );
}

/** 強制登入時顯示的整頁登入畫面 */
export default function LoginPage() {
  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="brand-mark login-mark">T</div>
        <h1>SW Tick Lab</h1>
        <div className="login-sub">魔靈召喚 · 符文配裝與 Speed Tick</div>
        <LoginForm />
        <div style={{ width: "100%", marginTop: 4 }}>
          <InstallAppButton />
        </div>
        <div className="login-qr">
          <SiteQr size={92} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 12.5 }}>用手機或平板開啟</div>
            <div className="tiny dim" style={{ marginTop: 2, lineHeight: 1.65 }}>
              掃描 QR code 就能在另一台裝置開啟並登入，存檔與儲存庫會自動還原。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
