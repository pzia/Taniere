import { asString, now } from "./db";
import type { Row } from "./db";
import type { Env } from "./env";
import { DomainError, ValidationError } from "./errors";

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export class CredentialService {
  constructor(
    private readonly db: D1Database,
    private readonly env: Env,
  ) {}

  private async encryptionKey(): Promise<CryptoKey> {
    if (!this.env.CREDENTIALS_KEK) {
      throw new DomainError(
        503,
        "credentials_not_configured",
        "Le coffre de secrets n’est pas configuré",
      );
    }
    let raw: Uint8Array;
    try {
      raw = decodeBase64Url(this.env.CREDENTIALS_KEK);
    } catch {
      throw new DomainError(
        503,
        "credentials_not_configured",
        "La clé du coffre est invalide",
      );
    }
    if (raw.length !== 32) {
      throw new DomainError(
        503,
        "credentials_not_configured",
        "La clé du coffre doit contenir 32 octets",
      );
    }
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
  }

  async setPrimApiKey(apiKey: string): Promise<void> {
    const clean = apiKey.trim();
    if (!clean || clean.length > 500)
      throw new ValidationError("Clé PRIM invalide");
    const key = await this.encryptionKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv,
          additionalData: new TextEncoder().encode("prim_api_key"),
          tagLength: 128,
        },
        key,
        new TextEncoder().encode(clean),
      ),
    );
    const timestamp = now();
    await this.db
      .prepare(
        `INSERT INTO encrypted_credentials (name, ciphertext, iv, created_at, updated_at)
      VALUES ('prim_api_key', ?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET ciphertext = excluded.ciphertext, iv = excluded.iv, updated_at = excluded.updated_at`,
      )
      .bind(
        encodeBase64Url(ciphertext),
        encodeBase64Url(iv),
        timestamp,
        timestamp,
      )
      .run();
  }

  private async decryptPrimApiKey(): Promise<string | null> {
    const row = await this.db
      .prepare(
        "SELECT ciphertext, iv FROM encrypted_credentials WHERE name = 'prim_api_key'",
      )
      .first<Row>();
    if (!row) return null;
    const key = await this.encryptionKey();
    try {
      const decrypted = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: decodeBase64Url(asString(row.iv)),
          additionalData: new TextEncoder().encode("prim_api_key"),
          tagLength: 128,
        },
        key,
        decodeBase64Url(asString(row.ciphertext)),
      );
      return new TextDecoder().decode(decrypted);
    } catch {
      throw new DomainError(
        500,
        "credential_decrypt_failed",
        "Le secret PRIM ne peut pas être déchiffré",
      );
    }
  }

  async getPrimApiKeyRecord(): Promise<{
    apiKey: string;
    source: "encrypted_credentials" | "environment";
  } | null> {
    const stored = await this.decryptPrimApiKey();
    if (stored) return { apiKey: stored, source: "encrypted_credentials" };
    return this.env.PRIM_API_KEY
      ? { apiKey: this.env.PRIM_API_KEY, source: "environment" }
      : null;
  }

  async getPrimApiKey(): Promise<string | null> {
    return (await this.getPrimApiKeyRecord())?.apiKey ?? null;
  }

  async hasPrimApiKey(): Promise<boolean> {
    return Boolean(await this.getPrimApiKey());
  }
}
