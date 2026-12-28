import { asString, hashText, isoFromNow, now } from "./db";
import type { Row } from "./db";
import type { Env } from "./env";
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "./errors";
import { verifyOrigin } from "./http";

export interface SessionContext {
  tokenHash: string;
  csrfToken: string;
  expiresAt: string;
}

export interface AgentKeyMetadata {
  label: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function randomToken(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export const PASSWORD_HASH_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt,
        iterations: PASSWORD_HASH_ITERATIONS,
      },
      key,
      256,
    ),
  );
  return `pbkdf2_sha256$${PASSWORD_HASH_ITERATIONS}$${encodeBase64Url(salt)}$${encodeBase64Url(hash)}`;
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1)
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  return difference === 0;
}

function parseCookies(request: Request): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

function cookie(
  name: string,
  value: string,
  maxAge: number,
  httpOnly: boolean,
): string {
  return `${name}=${encodeURIComponent(value)}; Secure; ${httpOnly ? "HttpOnly; " : ""}SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

export class AuthService {
  constructor(
    private readonly db: D1Database,
    private readonly env: Env,
  ) {}

  private async checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    const stub = this.env.RATE_LIMITER.get(
      this.env.RATE_LIMITER.idFromName("global"),
    );
    const response = await stub.fetch("https://rate-limit.internal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, limit, windowSeconds }),
    });
    const result = (await response.json()) as {
      allowed: boolean;
      retryAfter: number;
    };
    if (!result.allowed) {
      throw new DomainError(
        429,
        "rate_limited",
        "Trop de requêtes, veuillez réessayer plus tard",
        { retry_after: result.retryAfter },
      );
    }
  }

  async isSetupRequired(): Promise<boolean> {
    const user = await this.db
      .prepare("SELECT id FROM user_credentials WHERE id = 1")
      .first<Row>();
    return !user && !this.env.AUTH_PASSWORD_HASH;
  }

  private async verifyPasswordHash(
    password: string,
    encoded: string,
  ): Promise<boolean> {
    const [algorithm, iterationsText, saltText, expectedText, ...rest] =
      encoded.split("$");
    const iterations = Number(iterationsText);
    if (
      algorithm !== "pbkdf2_sha256" ||
      !/^[1-9]\d*$/.test(iterationsText ?? "") ||
      !Number.isSafeInteger(iterations) ||
      iterations > PASSWORD_HASH_ITERATIONS ||
      !saltText ||
      !expectedText ||
      rest.length > 0
    ) {
      throw new DomainError(
        503,
        "auth_not_configured",
        "Format du hash de mot de passe invalide ou coût PBKDF2 non supporté",
      );
    }
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const salt = decodeBase64Url(saltText);
    const expected = decodeBase64Url(expectedText);
    const derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        key,
        expected.length * 8,
      ),
    );
    return constantTimeEqual(derived, expected);
  }

  async verifyPassword(password: string): Promise<boolean> {
    const user = await this.db
      .prepare("SELECT password_hash FROM user_credentials WHERE id = 1")
      .first<Row>();
    const encoded = user
      ? asString(user.password_hash)
      : this.env.AUTH_PASSWORD_HASH;
    if (!encoded)
      throw new DomainError(
        503,
        "auth_not_configured",
        "Authentification non configurée",
      );
    return this.verifyPasswordHash(password, encoded);
  }

  private async createSession(): Promise<{
    headers: Headers;
    csrfToken: string;
  }> {
    const token = randomToken();
    const csrfToken = randomToken();
    const tokenHash = await hashText(token);
    const csrfHash = await hashText(csrfToken);
    const timestamp = now();
    const expiresAt = isoFromNow(12 * 60 * 60);
    await this.db
      .prepare(
        "INSERT INTO sessions (token_hash, csrf_hash, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(tokenHash, csrfHash, expiresAt, timestamp, timestamp)
      .run();
    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      cookie("__Host-immo_session", token, 12 * 60 * 60, true),
    );
    headers.append(
      "Set-Cookie",
      cookie("immo_csrf", csrfToken, 12 * 60 * 60, false),
    );
    return { headers, csrfToken };
  }

  async login(
    request: Request,
    password: string,
  ): Promise<{ headers: Headers; csrfToken: string }> {
    verifyOrigin(request);
    await this.checkRateLimit("login", 10, 60);
    if (await this.isSetupRequired()) {
      throw new DomainError(
        403,
        "setup_required",
        "Créez le mot de passe utilisateur avant de vous connecter",
      );
    }
    if (!(await this.verifyPassword(password)))
      throw new UnauthorizedError("Mot de passe incorrect");
    return this.createSession();
  }

  async setup(
    request: Request,
    password: string,
    confirmPassword: string,
  ): Promise<{ headers: Headers; csrfToken: string }> {
    verifyOrigin(request);
    await this.checkRateLimit("setup", 5, 60);
    if (password !== confirmPassword)
      throw new ValidationError("Les deux mots de passe ne correspondent pas");
    if (password.length < 12 || password.length > 200)
      throw new ValidationError(
        "Le mot de passe doit contenir entre 12 et 200 caractères",
      );
    if (!(await this.isSetupRequired()))
      throw new ConflictError(
        "L’initialisation utilisateur a déjà été effectuée",
      );
    const passwordHash = await hashPassword(password);
    const timestamp = now();
    const result = await this.db
      .prepare(
        `INSERT INTO user_credentials (id, password_hash, created_at, updated_at)
      SELECT 1, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user_credentials WHERE id = 1)`,
      )
      .bind(passwordHash, timestamp, timestamp)
      .run();
    if (result.meta.changes !== 1)
      throw new ConflictError(
        "L’initialisation utilisateur a déjà été effectuée",
      );
    return this.createSession();
  }

  async session(request: Request): Promise<SessionContext> {
    const cookies = parseCookies(request);
    const token = cookies["__Host-immo_session"];
    const csrfToken = cookies["immo_csrf"];
    if (!token || !csrfToken) throw new UnauthorizedError();
    const tokenHash = await hashText(token);
    const row = await this.db
      .prepare("SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?")
      .bind(tokenHash, now())
      .first<Row>();
    if (!row) throw new UnauthorizedError("Session expirée ou invalide");
    const csrfHash = await hashText(csrfToken);
    if (
      !constantTimeEqual(
        new TextEncoder().encode(csrfHash),
        new TextEncoder().encode(asString(row.csrf_hash)),
      )
    ) {
      throw new UnauthorizedError("Jeton CSRF invalide");
    }
    return { tokenHash, csrfToken, expiresAt: asString(row.expires_at) };
  }

  async requireCsrf(request: Request, session: SessionContext): Promise<void> {
    verifyOrigin(request);
    const header = request.headers.get("X-CSRF-Token");
    if (
      !header ||
      !constantTimeEqual(
        new TextEncoder().encode(header),
        new TextEncoder().encode(session.csrfToken),
      )
    ) {
      throw new ForbiddenError("Jeton CSRF manquant ou invalide");
    }
    const headerHash = await hashText(header);
    const row = await this.db
      .prepare("SELECT csrf_hash FROM sessions WHERE token_hash = ?")
      .bind(session.tokenHash)
      .first<Row>();
    if (
      !row ||
      !constantTimeEqual(
        new TextEncoder().encode(headerHash),
        new TextEncoder().encode(asString(row.csrf_hash)),
      )
    ) {
      throw new ForbiddenError("Jeton CSRF révoqué");
    }
  }

  async logout(request: Request): Promise<Headers> {
    const cookies = parseCookies(request);
    const token = cookies["__Host-immo_session"];
    if (token)
      await this.db
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await hashText(token))
        .run();
    const headers = new Headers();
    headers.append("Set-Cookie", cookie("__Host-immo_session", "", 0, true));
    headers.append("Set-Cookie", cookie("immo_csrf", "", 0, false));
    return headers;
  }

  async authenticateMcp(request: Request): Promise<void> {
    const authorization = request.headers.get("Authorization") ?? "";
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
    if (!match?.[1]) throw new UnauthorizedError("Bearer MCP invalide");
    const keyHash = await hashText(match[1]);
    const key = await this.db
      .prepare(
        `SELECT key_hash FROM agent_keys WHERE key_hash = ?
      AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
      )
      .bind(keyHash, now())
      .first<Row>();
    if (!key) throw new UnauthorizedError("Secret MCP révoqué ou invalide");
    await this.db
      .prepare("UPDATE agent_keys SET last_used_at = ? WHERE key_hash = ?")
      .bind(now(), keyHash)
      .run();
  }

  async listAgentKeys(): Promise<AgentKeyMetadata[]> {
    const result = await this.db
      .prepare(
        `SELECT label, created_at, last_used_at, revoked_at, expires_at
      FROM agent_keys ORDER BY created_at DESC`,
      )
      .all<Row>();
    return (result.results ?? []).map((row) => ({
      label: asString(row.label),
      created_at: asString(row.created_at),
      last_used_at: row.last_used_at ? asString(row.last_used_at) : null,
      revoked_at: row.revoked_at ? asString(row.revoked_at) : null,
      expires_at: row.expires_at ? asString(row.expires_at) : null,
    }));
  }

  async createAgentKey(
    label: string,
  ): Promise<{ secret: string; key: AgentKeyMetadata }> {
    const cleanLabel = label.trim();
    if (cleanLabel.length < 1 || cleanLabel.length > 80)
      throw new ValidationError("Libellé de clé invalide");
    const duplicate = await this.db
      .prepare(
        "SELECT key_hash FROM agent_keys WHERE label = ? AND revoked_at IS NULL",
      )
      .bind(cleanLabel)
      .first<Row>();
    if (duplicate)
      throw new ConflictError(
        "Ce libellé est déjà utilisé par un secret actif",
      );
    const active = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM agent_keys WHERE revoked_at IS NULL",
      )
      .first<Row>();
    if (Number(active?.count ?? 0) >= 2)
      throw new ConflictError(
        "Deux secrets actifs maximum pendant la rotation",
      );
    const secret = randomToken();
    const timestamp = now();
    await this.db
      .prepare(
        "INSERT INTO agent_keys (key_hash, label, created_at) VALUES (?, ?, ?)",
      )
      .bind(await hashText(secret), cleanLabel, timestamp)
      .run();
    return {
      secret,
      key: {
        label: cleanLabel,
        created_at: timestamp,
        last_used_at: null,
        revoked_at: null,
        expires_at: null,
      },
    };
  }

  async revokeAgentKey(label: string): Promise<void> {
    const result = await this.db
      .prepare(
        "UPDATE agent_keys SET revoked_at = ? WHERE label = ? AND revoked_at IS NULL",
      )
      .bind(now(), label)
      .run();
    if (!result.meta.changes)
      throw new ValidationError("Secret actif introuvable pour ce libellé");
  }
}
