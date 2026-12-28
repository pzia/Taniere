import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PropertyDetail } from "../src/shared/types";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import { handleMcp } from "../src/worker/mcp";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

interface McpEnvelope {
  result?: {
    serverInfo?: { name: string };
    tools?: Array<{ name: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: { message: string };
}

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let auth: AuthService;
let secret: string;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  repository = new Repository(database.db);
  auth = new AuthService(database.db, env);
  secret = (await auth.createAgentKey("contract-test")).secret;
});

afterEach(async () => {
  await database?.dispose();
});

async function rpc(
  method: string,
  params: unknown = {},
  token = secret,
): Promise<{ status: number; body: McpEnvelope }> {
  const response = await handleMcp(
    new Request("https://taniere.test/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
    repository,
  );
  return {
    status: response.status,
    body: (await response.json()) as McpEnvelope,
  };
}

describe("contrat MCP", () => {
  it("refuse un Bearer invalide ou révoqué", async () => {
    expect((await rpc("ping", {}, "x".repeat(43))).status).toBe(401);
    await auth.revokeAgentKey("contract-test");
    expect((await rpc("ping")).status).toBe(401);
  });

  it("négocier initialize, expose les outils statiques et sert les sept chapitres", async () => {
    const initialized = await rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(initialized.body.result?.serverInfo?.name).toBe("taniere");
    const tools = await rpc("tools/list");
    const names = tools.body.result?.tools?.map((tool) => tool.name) ?? [];
    expect(names).toEqual(
      expect.arrayContaining([
        "get_agent_documentation",
        "create_property",
        "update_agent_notes",
        "set_property_metadata",
        "add_listing_observation",
        "propose_property_merge",
        "list_property_merge_proposals",
      ]),
    );
    for (const topic of [
      "overview",
      "properties",
      "search",
      "locations",
      "notes",
      "errors",
      "changelog",
    ]) {
      const document = await rpc("tools/call", {
        name: "get_agent_documentation",
        arguments: { topic },
      });
      expect(document.body.result?.structuredContent).toMatchObject({
        topic,
        docs_version: "1.3.0",
        api_version: "1.3.0",
      });
    }
  });

  it("applique les statuts de chambres, l’idempotence et la propriété des notes", async () => {
    const args = {
      status_code: "to_visit",
      address_label: "10 rue MCP, Paris",
      price_eur: 800_000,
      surface_m2: 65,
      bedrooms: null,
      bedrooms_status: "unknown",
      idempotency_key: "mcp-contract-0001",
    };
    const created = await rpc("tools/call", {
      name: "create_property",
      arguments: args,
    });
    expect(created.body.result?.isError).toBe(false);
    const property = created.body.result?.structuredContent
      ?.property as PropertyDetail;
    expect(property.bedrooms).toBeNull();
    const replay = await rpc("tools/call", {
      name: "create_property",
      arguments: args,
    });
    expect(
      (replay.body.result?.structuredContent?.property as PropertyDetail).id,
    ).toBe(property.id);
    const missingStatus = await rpc("tools/call", {
      name: "create_property",
      arguments: {
        ...args,
        bedrooms_status: undefined,
        idempotency_key: "mcp-contract-0002",
      },
    });
    expect(missingStatus.body.result?.isError).toBe(true);

    const forbidden = await rpc("tools/call", {
      name: "update_property",
      arguments: { id: property.id, version: 1, user_notes: "interdit" },
    });
    expect(forbidden.body.result?.isError).toBe(true);
    const noted = await rpc("tools/call", {
      name: "update_agent_notes",
      arguments: { id: property.id, version: 1, agent_notes: "Question" },
    });
    const updated = noted.body.result?.structuredContent
      ?.property as PropertyDetail;
    expect(updated).toMatchObject({
      agent_notes: "Question",
      agent_notes_last_writer: "agent",
      user_notes: "",
    });

    const metadata = await rpc("tools/call", {
      name: "set_property_metadata",
      arguments: {
        id: property.id,
        definition_key: "storage.cellar",
        value: true,
        source: "agent",
        confidence: 0.9,
        version: updated.version,
      },
    });
    const withMetadata = metadata.body.result?.structuredContent
      ?.property as PropertyDetail;
    expect(
      withMetadata.metadata.find(
        (item) => item.definition_key === "storage.cellar",
      )?.value,
    ).toBe(true);
  });
});
