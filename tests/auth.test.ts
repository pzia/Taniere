import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let auth: AuthService;

async function passwordHash(password: string): Promise<string> {
  const salt = new Uint8Array(16).fill(7);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600_000 },
    key,
    256,
  );
  return `pbkdf2_sha256$600000$${Buffer.from(salt).toString("base64url")}$${Buffer.from(hash).toString("base64url")}`;
}

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db, await passwordHash("mot-de-passe-test"));
  auth = new AuthService(database.db, env);
});

afterEach(async () => {
  await database?.dispose();
});

function loginRequest(
  password: string,
  origin = "https://taniere.test",
): Request {
  return new Request("https://taniere.test/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ password }),
  });
}

describe("session utilisateur", () => {
  it("refuse un mauvais mot de passe et une origine invalide", async () => {
    await expect(
      auth.login(loginRequest("incorrect"), "incorrect"),
    ).rejects.toThrow();
    await expect(
      auth.login(
        loginRequest("mot-de-passe-test", "null"),
        "mot-de-passe-test",
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("crée une session hashée et exige le jeton CSRF sur les mutations", async () => {
    const login = await auth.login(
      loginRequest("mot-de-passe-test"),
      "mot-de-passe-test",
    );
    const setCookies = login.headers.getSetCookie();
    expect(
      setCookies.some(
        (cookie) =>
          cookie.startsWith("__Host-immo_session=") &&
          cookie.includes("HttpOnly") &&
          cookie.includes("SameSite=Strict"),
      ),
    ).toBe(true);
    const cookie = setCookies.map((item) => item.split(";")[0]).join("; ");
    const request = new Request("https://taniere.test/api/properties", {
      headers: { Cookie: cookie },
    });
    const session = await auth.session(request);
    expect(session.csrfToken).toBe(login.csrfToken);
    const stored = await database.db
      .prepare("SELECT token_hash FROM sessions")
      .first<{ token_hash: string }>();
    const rawSession = decodeURIComponent(
      setCookies
        .find((item) => item.startsWith("__Host-immo_session="))!
        .split(";")[0]!
        .split("=")[1]!,
    );
    expect(stored?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.token_hash).not.toBe(rawSession);
    await expect(auth.requireCsrf(request, session)).rejects.toMatchObject({
      status: 403,
    });
    const mutation = new Request("https://taniere.test/api/properties", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "X-CSRF-Token": login.csrfToken,
        Origin: "https://taniere.test",
      },
    });
    await expect(auth.requireCsrf(mutation, session)).resolves.toBeUndefined();
  });

  it("limite la rotation à deux secrets actifs et révoque l’ancien", async () => {
    await auth.createAgentKey("first");
    const second = await auth.createAgentKey("second");
    await expect(auth.createAgentKey("third")).rejects.toMatchObject({
      status: 409,
    });
    await auth.revokeAgentKey("first");
    const third = await auth.createAgentKey("third");
    expect(third.secret).toHaveLength(43);
    expect(second.secret).toHaveLength(43);
    await auth.revokeAgentKey("second");
    await auth.revokeAgentKey("third");
  });
});
