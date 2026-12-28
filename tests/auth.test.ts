import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleApi } from "../src/worker/api";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import type { Repository } from "../src/worker/repository";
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
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 },
    key,
    256,
  );
  return `pbkdf2_sha256$100000$${Buffer.from(salt).toString("base64url")}$${Buffer.from(hash).toString("base64url")}`;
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

function setupRequest(password: string, confirmPassword = password): Request {
  return new Request("https://taniere.test/api/auth/setup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://taniere.test",
    },
    body: JSON.stringify({ password, confirmPassword }),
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

  it("accepte le hash d’environnement configuré", async () => {
    await expect(auth.isSetupRequired()).resolves.toBe(false);
    await expect(
      auth.login(loginRequest("mot-de-passe-test"), "mot-de-passe-test"),
    ).resolves.toMatchObject({ csrfToken: expect.any(String) });
  });

  it("refuse un coût PBKDF2 supérieur au plafond Workers", async () => {
    env.AUTH_PASSWORD_HASH = (await passwordHash("mot-de-passe-test")).replace(
      "$100000$",
      "$100001$",
    );
    auth = new AuthService(database.db, env);
    await expect(
      auth.verifyPassword("mot-de-passe-test"),
    ).rejects.toMatchObject({ status: 503, code: "auth_not_configured" });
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

describe("initialisation du compte unique", () => {
  beforeEach(() => {
    env.AUTH_PASSWORD_HASH = "";
    auth = new AuthService(database.db, env);
  });

  it("exige la création initiale et valide la confirmation et la longueur", async () => {
    await expect(auth.isSetupRequired()).resolves.toBe(true);
    await expect(
      auth.login(loginRequest("mot-de-passe-test"), "mot-de-passe-test"),
    ).rejects.toMatchObject({ status: 403, code: "setup_required" });
    await expect(
      auth.setup(setupRequest("court"), "court", "court"),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      auth.setup(
        setupRequest("mot-de-passe-test", "autre-mot-de-passe"),
        "mot-de-passe-test",
        "autre-mot-de-passe",
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("crée le hash et la session puis refuse une seconde initialisation", async () => {
    const password = "mot-de-passe-test";
    const session = await auth.setup(
      setupRequest(password),
      password,
      password,
    );
    expect(session.headers.getSetCookie()).toHaveLength(2);
    await expect(auth.isSetupRequired()).resolves.toBe(false);
    const stored = await database.db
      .prepare("SELECT password_hash FROM user_credentials WHERE id = 1")
      .first<{ password_hash: string }>();
    expect(stored?.password_hash).toMatch(/^pbkdf2_sha256\$100000\$/);
    expect(stored?.password_hash).not.toContain(password);
    await expect(
      auth.setup(setupRequest(password), password, password),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      auth.login(loginRequest(password), password),
    ).resolves.toMatchObject({ csrfToken: expect.any(String) });
  });

  it("expose le statut public et l’initialisation par l’API", async () => {
    const repository = {} as Repository;
    const initial = await handleApi(
      new Request("https://taniere.test/api/auth/status"),
      env,
      repository,
    );
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ setupRequired: true });
    const password = "mot-de-passe-test";
    const created = await handleApi(setupRequest(password), env, repository);
    expect(created.status).toBe(201);
    expect(created.headers.getSetCookie()).toHaveLength(2);
    expect(await created.json()).toMatchObject({
      authenticated: true,
      csrfToken: expect.any(String),
    });
    const ready = await handleApi(
      new Request("https://taniere.test/api/auth/status"),
      env,
      repository,
    );
    expect(await ready.json()).toEqual({ setupRequired: false });
  });

  it("n’autorise qu’une seule initialisation concurrente", async () => {
    const password = "mot-de-passe-test";
    const results = await Promise.allSettled([
      auth.setup(setupRequest(password), password, password),
      auth.setup(setupRequest(password), password, password),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected).toMatchObject({
      status: "rejected",
      reason: { status: 409 },
    });
  });
});
