import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComparablesPanel } from "../src/components/ComparablesPanel";
import { PropertyEditor } from "../src/components/PropertyEditor";
import type { DvfComparablesResult } from "../src/shared/dvf-comparables";
import type { PropertyDetail } from "../src/shared/types";
import {
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import { handleApi } from "../src/worker/api";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import { handleMcp } from "../src/worker/mcp";
import { DVF_RESOURCES } from "../src/worker/dvf-comparables";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";
import { DVF_TEST_RESOURCE_ID, dvfCsv, dvfMetadata } from "./dvf-fixtures";

interface RpcBody {
  result?: {
    tools?: Array<{ name: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
}

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let auth: AuthService;
let property: PropertyDetail;
let cookie: string;
let csrfToken: string;
let secret: string;
let calls: string[];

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
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T12:00:00.000Z"));
  database = await createTestDatabase();
  env = testEnv(database.db, await passwordHash("mot-de-passe-test"));
  repository = new Repository(database.db);
  auth = new AuthService(database.db, env);
  const created = await repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "1 rue du Sujet, 75011 Paris",
      price_eur: 700_000,
      surface_m2: 70,
      bedrooms: 2,
      bedrooms_status: "confirmed",
    }),
    "user",
  );
  property = await repository.addLocation(
    created.id,
    userLocationSchema.parse({
      version: created.version,
      normalized_address: "1 rue du Sujet, 75011 Paris",
      latitude: 48.85,
      longitude: 2.35,
      uncertainty_radius_m: 25,
      precision: "rooftop",
      source: "fixture",
      reason: "Fixture DVF",
    }),
    "user",
  );
  const login = await auth.login(
    new Request("https://taniere.test/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "mot-de-passe-test" }),
    }),
    "mot-de-passe-test",
  );
  cookie = login.headers
    .getSetCookie()
    .map((item) => item.split(";")[0])
    .join("; ");
  csrfToken = login.csrfToken;
  secret = (await auth.createAgentKey("dvf-contract")).secret;
  calls = [];
  const fetcher = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    if (
      url ===
      "https://www.data.gouv.fr/api/1/datasets/5cc1b94a634f4165e96436c1/"
    ) {
      return Response.json({
        id: "5cc1b94a634f4165e96436c1",
        resources: DVF_RESOURCES.map((resource) => ({
          ...dvfMetadata(resource.resource_id),
          title: resource.title,
        })),
      });
    }
    if (url.startsWith("https://tabular-api.data.gouv.fr/api/resources/")) {
      if (
        url.startsWith(
          `https://tabular-api.data.gouv.fr/api/resources/${DVF_TEST_RESOURCE_ID}/data/csv/`,
        )
      ) {
        return new Response(dvfCsv(), {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        });
      }
      return new Response("indisponible", { status: 404 });
    }
    throw new Error(`URL inattendue : ${url}`);
  };
  vi.stubGlobal("fetch", fetcher);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await database?.dispose();
});

async function rest(
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown,
): Promise<{
  status: number;
  body: { result: DvfComparablesResult; history: unknown[] };
}> {
  const response = await handleApi(
    new Request(`https://taniere.test${path}`, {
      method,
      headers: {
        Cookie: cookie,
        Origin: "https://taniere.test",
        ...(body === undefined
          ? {}
          : {
              "Content-Type": "application/json",
              "X-CSRF-Token": csrfToken,
            }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    repository,
  );
  return {
    status: response.status,
    body: (await response.json()) as {
      result: DvfComparablesResult;
      history: unknown[];
    },
  };
}

async function mcp(
  method: string,
  params: unknown = {},
): Promise<{ status: number; body: RpcBody }> {
  const response = await handleMcp(
    new Request("https://taniere.test/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
    repository,
  );
  return { status: response.status, body: await response.json() };
}

describe("contrat REST, MCP et UI des comparables", () => {
  it("sert le même résultat REST et MCP, puis valide le recalcul explicite", async () => {
    const first = await rest(`/api/properties/${property.id}/comparables`);
    expect(first.status).toBe(200);
    const firstResult = first.body.result as DvfComparablesResult;
    expect(firstResult.comparables).toHaveLength(5);
    expect(firstResult.sources).toHaveLength(6);
    expect(
      firstResult.sources.filter((source) => source.status === "ok"),
    ).toHaveLength(1);
    expect(firstResult.warnings.map((warning) => warning.code)).toContain(
      "partial_source_failure",
    );
    expect(first.body.history).toHaveLength(1);
    const initialCalls = calls.length;
    expect(initialCalls).toBe(7);

    const second = await rest(`/api/properties/${property.id}/comparables`);
    const secondResult = second.body.result as DvfComparablesResult;
    expect(secondResult.cache_state).toBe("hit");
    expect(calls).toHaveLength(initialCalls);

    const tools = await mcp("tools/list");
    const names = tools.body.result?.tools?.map((tool) => tool.name) ?? [];
    expect(names).toHaveLength(33);
    expect(names).toEqual(
      expect.arrayContaining([
        "get_property_comparables",
        "recompute_property_comparables",
      ]),
    );
    const fromMcp = await mcp("tools/call", {
      name: "get_property_comparables",
      arguments: { id: property.id },
    });
    expect(fromMcp.body.result?.isError).toBe(false);
    const mcpResult = fromMcp.body.result?.structuredContent
      ?.result as DvfComparablesResult;
    expect(mcpResult.cache_state).toBe("hit");
    expect(mcpResult.comparables).toEqual(secondResult.comparables);
    expect(calls).toHaveLength(initialCalls);

    const invalid = await mcp("tools/call", {
      name: "recompute_property_comparables",
      arguments: {
        id: property.id,
        version: property.version,
        force_recalc: false,
        idempotency_key: "test-test-test",
      },
    });
    expect(invalid.body.result?.isError).toBe(true);
    expect(calls).toHaveLength(initialCalls);
    const missingForce = await mcp("tools/call", {
      name: "recompute_property_comparables",
      arguments: {
        id: property.id,
        version: property.version,
        idempotency_key: "test-test-test",
      },
    });
    expect(missingForce.body.result?.isError).toBe(true);
    expect(calls).toHaveLength(initialCalls);

    const recomputed = await mcp("tools/call", {
      name: "recompute_property_comparables",
      arguments: {
        id: property.id,
        version: property.version,
        force_recalc: true,
        idempotency_key: "fixture-fixture-fixture",
      },
    });
    expect(recomputed.body.result?.isError).toBe(false);
    const recomputedResult = recomputed.body.result?.structuredContent
      ?.result as DvfComparablesResult;
    expect(recomputedResult.cache_state).toBe("recalculated");
    expect(recomputedResult.sources[0]?.extract_cache_hit).toBe(true);
    expect(calls).toHaveLength(initialCalls + 6);

    const replay = await mcp("tools/call", {
      name: "recompute_property_comparables",
      arguments: {
        id: property.id,
        version: property.version,
        force_recalc: true,
        idempotency_key: "fixture-fixture-fixture",
      },
    });
    expect(
      (replay.body.result?.structuredContent?.result as DvfComparablesResult)
        .cache_state,
    ).toBe("idempotent_replay");
    expect(calls).toHaveLength(initialCalls + 6);
  }, 30_000);

  it("expose l’onglet et les deux actions distinctes dans l’UI", async () => {
    const markup = renderToStaticMarkup(
      createElement(ComparablesPanel, { property }),
    );
    expect(markup).toContain("Ventes DVF comparables");
    expect(markup).toContain("Paramètres avancés de scoring");
    expect(markup).toContain("Recalculer");
    expect(markup).toContain("Actualiser l’extrait DVF");
    expect(markup).toContain("Inclure la proximité de prix");
    const editor = renderToStaticMarkup(
      createElement(PropertyEditor, {
        property,
        statuses: await repository.listStatuses(),
        definitions: [],
        onChanged: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(editor).toContain("Comparables");
    expect(calls).toHaveLength(0);
  });
});
