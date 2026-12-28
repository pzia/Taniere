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

  it("désactive l’ancienne route PRIM en lecture et en écriture", async () => {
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
    await expect(
      handleApi(
        new Request("https://taniere.test/api/integrations/prim", {
          headers: { Cookie: cookie },
        }),
        env,
        {} as Repository,
      ),
    ).rejects.toMatchObject({ status: 409, code: "prim_disabled" });
    await expect(
      handleApi(
        new Request("https://taniere.test/api/integrations/prim", {
          method: "POST",
          headers: {
            Cookie: cookie,
            Origin: "https://taniere.test",
            "Content-Type": "application/json",
            "X-CSRF-Token": login.csrfToken,
          },
          body: JSON.stringify({ apiKey: "cle-prim-interdite" }),
        }),
        env,
        {} as Repository,
      ),
    ).rejects.toMatchObject({ status: 409, code: "prim_disabled" });
  });

  it("utilise la clé déchiffrée pour l’appel PRIM", async () => {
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
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      Accept: "application/json",
      apikey: apiKey,
    });
  });
});

describe("configuration de mobilité", () => {
  it("expose les versions sans le jeton et désactive la saisie PRIM en mode BAN/MOTIS", async () => {
    const password = "mot-de-passe-test";
    env.AUTH_PASSWORD_HASH = await hashPassword(password);
    env.TRAVEL_PROVIDER = "ban-motis";
    env.MOTIS_BASE_URL = "https://motis.test";
    env.MOTIS_API_TOKEN = "jeton-motis-de-test";
    env.MOTIS_ENGINE_VERSION = "v2.11.4";
    env.MOTIS_GTFS_VERSION = "gtfs-test";
    env.MOTIS_OSM_VERSION = "osm-test";
    env.GEOPF_DATA_VERSION = "2026-12-28";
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
    const response = await handleApi(
      new Request("https://taniere.test/api/integrations/mobility", {
        headers: { Cookie: cookie },
      }),
      env,
      {} as Repository,
    );
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(body)).toMatchObject({
      provider: "ban-motis",
      scheduleType: "theoretical",
      motisConfigured: true,
      versions: {
        engine: "v2.11.4",
        gtfs: "gtfs-test",
        osm: "osm-test",
        geoplateforme: "2026-12-28",
      },
    });
    expect(body).not.toContain("jeton-motis-de-test");
  });
});
