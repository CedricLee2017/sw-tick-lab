export interface UserRow {
  id: number;
  email: string;
  name: string | null;
  picture: string | null;
  role: string;
  /** 舊版方案欄位（保留在資料表，角色與頁面開放權限已改由 role + settings.member_features 決定） */
  tier?: string;
  /** 會員綁定的遊戲 ID（wizard_id）；未綁定為 null */
  bound_wizard_id?: number | null;
  status: string;
  password_hash: string | null;
  password_salt: string | null;
  password_updated_at: number | null;
  google_sub: string | null;
  created_at: number;
  last_login_at: number | null;
  consent_at: number | null;
}

export interface PublicUser {
  id: number;
  email: string;
  name: string | null;
  picture: string | null;
  role: string;
  isAdmin: boolean;
  /** 會員綁定的遊戲 ID（wizard_id）；尚未上傳過則為 null */
  boundWizardId: number | null;
  createdAt: number;
  lastLoginAt: number | null;
}

export function isAdminEmail(adminEmails: string | undefined, email: string): boolean {
  if (!adminEmails) return false;
  return adminEmails
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

export function toPublicUser(row: UserRow): PublicUser {
  const bound = row.bound_wizard_id == null ? null : Number(row.bound_wizard_id);
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    picture: row.picture,
    role: row.role,
    isAdmin: row.role === "admin",
    boundWizardId: bound && Number.isFinite(bound) && bound > 0 ? bound : null,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export async function userById(db: D1Database, id: number): Promise<UserRow | null> {
  return db.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<UserRow>();
}

export async function userByEmail(db: D1Database, email: string): Promise<UserRow | null> {
  return db.prepare("SELECT * FROM users WHERE email = ?1").bind(email.toLowerCase()).first<UserRow>();
}

export async function createUser(
  db: D1Database,
  input: { email: string; name: string | null; hash: string; salt: string; admin: boolean },
): Promise<UserRow> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare(
      `INSERT INTO users (email, name, role, tier, status, password_hash, password_salt, password_updated_at, created_at, last_login_at)
       VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?6, ?7, ?7, ?7)
       RETURNING *`,
    )
    .bind(input.email, input.name, input.admin ? "admin" : "user", input.admin ? "full" : "basic", input.hash, input.salt, now)
    .first<UserRow>();
  if (!row) throw new Error("create user failed");
  return row;
}
