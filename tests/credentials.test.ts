import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleApi } from "../src/worker/api";
import { AuthService, hashPassword } from "../src/worker/auth";
import { CredentialService } from "../src/worker/credentials";
import type { Env } from "../src/worker/env";
import type { Repository } from "../src/worker/repository";
import { PrimService } from "../src/worker/travel";
import { createTestDatabase, testCredentialsKek, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let credentials: CredentialService;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  env.PRIM_API_KEY = "";
  credentials = new CredentialService(database.db, env);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await database?.dispose();
});

describe("coffre de la clé PRIM", () => {
  it("chiffre, déchiffre et rotate avec un nouvel IV sans stocker le clair", async () => {
    const firstKey = "cle-prim-de-test-1";
    const secondKey = "cle-prim-de-test-2";
    await credentials.setPrimApiKey(firstKey);
    const first = await database.db
      .prepare(
        "SELECT ciphertext, iv FROM encrypted_credentials WHERE name = 'prim_api_key'",
      )
      .first<{ ciphertext: string; iv: string }>();
    expect(first?.ciphertext).not.toContain(firstKey);
    expect(first?.iv).toBeTruthy();
    await expect(credentials.getPrimApiKey()).resolves.toBe(firstKey);
    await credentials.setPrimApiKey(secondKey);
    const second = await database.db
      .prepare(
        "SELECT ciphertext, iv FROM encrypted_credentials WHERE name = 'prim_api_key'",
      )
      .first<{ ciphertext: string; iv: string }>();
    expect(second?.iv).not.toBe(first?.iv);
    expect(second?.ciphertext).not.toBe(first?.ciphertext);
    await expect(credentials.getPrimApiKey()).resolves.toBe(secondKey);
  });

  it("refuse une clé de coffre absente ou incapable de déchiffrer", async () => {
    env.CREDENTIALS_KEK = "";
    await expect(
      credentials.setPrimApiKey("cle-prim-de-test"),
    ).rejects.toMatchObject({
      status: 503,
      code: "credentials_not_configured",
    });
    env.CREDENTIALS_KEK = testCredentialsKek();
    await credentials.setPrimApiKey("cle-prim-de-test");
    env.CREDENTIALS_KEK = Buffer.alloc(32, 9).toString("base64url");
    await expect(credentials.getPrimApiKey()).rejects.toMatchObject({
      status: 500,
      code: "credential_decrypt_failed",
    });
  });

  it("enregistre via l’API authentifiée sans jamais renvoyer la clé", async () => {
    const password = "mot-de-passe-test";
    env.AUTH_PASSWORD_HASH = await hashPassword(password);
    const auth = new AuthService(database.db, env);
    const login = await auth.login(
      new Request("https://taniere.test/api/auth/login", {
        method: "POST",
        headers: { Origin: "https://taniere.test" },
      }),
      password,
    );
    const cookie = login.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; ");
    const apiKey = "cle-prim-de-test-api";
    const mutation = await handleApi(
      new Request("https://taniere.test/api/integrations/prim", {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: "https://taniere.test",
          "Content-Type": "application/json",
          "X-CSRF-Token": login.csrfToken,
        },
        body: JSON.stringify({ apiKey }),
      }),
      env,
      {} as Repository,
    );
    expect(mutation.status).toBe(200);
    expect(await mutation.text()).not.toContain(apiKey);
    const status = await handleApi(
      new Request("https://taniere.test/api/integrations/prim", {
        headers: { Cookie: cookie },
      }),
      env,
      {} as Repository,
    );
    const body = await status.text();
    expect(JSON.parse(body)).toEqual({ configured: true, walkVerified: false });
    expect(body).not.toContain(apiKey);
    await expect(credentials.getPrimApiKey()).resolves.toBe(apiKey);
  });

  it("utilise la clé déchiffrée pour l’appel Navitia", async () => {
    const apiKey = "cle-prim-de-test-fetch";
    await credentials.setPrimApiKey(apiKey);
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) => {
        void _input;
        void _init;
        return Response.json({ places: [] });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const repository = {
      getCachedGeocode: async () => null,
      setCachedGeocode: async () => undefined,
    } as unknown as Repository;
    await new PrimService(env, repository).searchAddress("12 rue de Test");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://prim.invalid/marketplace/v2/navitia/places?q=12+rue+de+Test&count=8",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      Accept: "application/json",
      apikey: apiKey,
    });
  });
});
