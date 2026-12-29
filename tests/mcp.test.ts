import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PropertyDetail, TravelJob } from "../src/shared/types";
import {
  destinationInputSchema,
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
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
        "list_listing_source_domains",
        "propose_external_property_results",
        "propose_property_merge",
        "list_property_merge_proposals",
        "recompute_travel_times",
        "get_property_comparables",
        "recompute_property_comparables",
      ]),
    );
    expect(names).toHaveLength(33);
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
        docs_version: "1.13.1",
        api_version: "1.13.1",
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

  it("recalcule les temps avec le contexte demandé sans dupliquer les tâches", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse({
        status_code: "to_visit",
        address_label: "10 rue MCP, Paris",
        price_eur: 800_000,
        surface_m2: 65,
        bedrooms: null,
        bedrooms_status: "unknown",
      }),
      "user",
    );
    const withLocation = await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        version: property.version,
        normalized_address: "10 rue MCP, Paris",
        latitude: 48.85,
        longitude: 2.35,
        uncertainty_radius_m: 200,
        precision: "approximate",
        source: "test",
        reason: "Test du recalcul MCP",
      }),
      "user",
    );
    const destination = await repository.createDestination(
      destinationInputSchema.parse({
        name: "Travail MCP",
        address_label: "1 place de Test, Paris",
        latitude: 48.86,
        longitude: 2.36,
      }),
      10,
    );
    await database.db.prepare("DELETE FROM travel_jobs").run();

    const recomputed = await rpc("tools/call", {
      name: "recompute_travel_times",
      arguments: {},
    });
    expect(recomputed.body.result?.isError).toBe(false);
    expect(recomputed.body.result?.structuredContent).toMatchObject({
      docs_version: "1.13.1",
    });
    const jobs = recomputed.body.result?.structuredContent?.jobs as TravelJob[];
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      location_id: withLocation.location!.id,
      destination_id: destination.id,
      context_key: "businessday_0800_fr",
      provider_key: "prim:base_schedule",
      status: "pending",
    });

    const replay = await rpc("tools/call", {
      name: "recompute_travel_times",
      arguments: {},
    });
    expect(
      (replay.body.result?.structuredContent?.jobs as TravelJob[]).map(
        (job) => job.id,
      ),
    ).toEqual([jobs[0]!.id]);

    const evening = await rpc("tools/call", {
      name: "recompute_travel_times",
      arguments: { context_key: "soir" },
    });
    const eveningJobs = evening.body.result?.structuredContent
      ?.jobs as TravelJob[];
    expect(eveningJobs).toHaveLength(2);
    expect(eveningJobs.map((job) => job.context_key).sort()).toEqual([
      "businessday_0800_fr",
      "soir",
    ]);

    const invalid = await rpc("tools/call", {
      name: "recompute_travel_times",
      arguments: { context_key: "contexte invalide" },
    });
    expect(invalid.body.result?.isError).toBe(true);
    expect(invalid.body.result?.structuredContent).toMatchObject({
      error: { code: "validation_error" },
      docs_version: "1.13.1",
    });
    expect(await repository.listTravelJobs()).toHaveLength(2);
  });
});
