import type { SiegeBattle, SiegeMatchSummary } from "./siegeBattleCore";

export interface ApiUser {
  id: number;
  email: string;
  name: string | null;
  picture: string | null;
  role: string;
  /** 功能方案：basic = 基本分析；full = 完整功能 */
  tier: "basic" | "full";
  isAdmin: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface ApiConfig {
  forceLogin: boolean;
  /** 存檔備份（R2）是否可用 */
  uploads: boolean;
}

export interface ApiSiegeToken {
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface ApiSiegeBattles {
  battles: SiegeBattle[];
  hasMore: boolean;
  scope: "mine" | "guild";
  guild: string;
}

export interface ApiSiegeMatches {
  matches: SiegeMatchSummary[];
  scope: "mine" | "guild";
  guild: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const res = await fetch(path, { credentials: "same-origin", ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error || `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  config: () => request<ApiConfig>("/api/config"),
  me: () => request<{ user: ApiUser }>("/api/auth/me"),
  login: (email: string, verifier: string) =>
    request<{ user: ApiUser }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, verifier }) }),
  register: (email: string, name: string, verifier: string) =>
    request<{ user: ApiUser }>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, name, verifier }) }),
  changePassword: (current: string, next: string) =>
    request<{ ok: true }>("/api/auth/password", { method: "POST", body: JSON.stringify({ current, next }) }),
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),

  siegeToken: () => request<{ token: ApiSiegeToken | null }>("/api/siege/token"),
  createSiegeToken: () =>
    request<{ ok: true; token: string; prefix: string; createdAt: number }>("/api/siege/token", { method: "POST" }),
  revokeSiegeToken: () => request<{ ok: true }>("/api/siege/token", { method: "DELETE" }),
  siegeBattles: (scope: "mine" | "guild", guild = "", limit = 500, offset = 0) =>
    request<ApiSiegeBattles>(
      `/api/siege/battles?scope=${scope}&limit=${limit}&offset=${offset}${guild ? `&guild=${encodeURIComponent(guild)}` : ""}`,
    ),
  siegeMatches: (scope: "mine" | "guild", guild = "", limit = 400) =>
    request<ApiSiegeMatches>(
      `/api/siege/matches?scope=${scope}&limit=${limit}${guild ? `&guild=${encodeURIComponent(guild)}` : ""}`,
    ),
  uploadSiegeBattles: (battles: SiegeBattle[]) =>
    request<{ ok: true; received: number; inserted: number; duplicates: number }>("/api/siege/battles", {
      method: "POST",
      body: JSON.stringify({ battles }),
    }),
  uploadSiegeMatches: (matches: SiegeMatchSummary[]) =>
    request<{ ok: true; received: number; saved: number }>("/api/siege/matches", {
      method: "POST",
      body: JSON.stringify({ matches }),
    }),
};
