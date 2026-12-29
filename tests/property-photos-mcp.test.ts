import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PropertyDetail } from "../src/shared/types";
import {
  photoCreateSchema,
  propertyCreateSchema,
} from "../src/shared/validation";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import { handleMcp } from "../src/worker/mcp";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

interface McpEnvelope {
  result?: {
    tools?: Array<{ name: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
}

interface PhotoMutation {
  photo_id: string;
  replayed: boolean;
  property: PropertyDetail;
  docs_version: string;
}

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let secret: string;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  repository = new Repository(database.db);
  secret = (
    await new AuthService(database.db, env).createAgentKey("photo-test")
  ).secret;
});

afterEach(async () => {
  await database?.dispose();
});

async function rpc(
  method: string,
  params: unknown = {},
): Promise<{ status: number; body: McpEnvelope }> {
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
  return {
    status: response.status,
    body: (await response.json()) as McpEnvelope,
  };
}

async function createProperty(address: string): Promise<PropertyDetail> {
  return repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: address,
      price_eur: 700_000,
      surface_m2: 70,
      bedrooms: null,
      bedrooms_status: "unknown",
    }),
    "user",
  );
}

async function addUserPhoto(
  property: PropertyDetail,
  url: string,
): Promise<PropertyDetail> {
  return repository.addPhoto(
    property.id,
    photoCreateSchema.parse({
      version: property.version,
      url,
      caption: "Photo utilisateur",
      position: property.photos.length,
    }),
  );
}

async function callTool(name: string, args: Record<string, unknown>) {
  return rpc("tools/call", { name, arguments: args });
}

describe("photos et couverture via MCP", () => {
  it("ajoute une photo agent idempotente et sa couverture dans la même version", async () => {
    const tools = await rpc("tools/list");
    expect(tools.body.result?.tools).toHaveLength(33);
    expect(tools.body.result?.tools?.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "add_property_photo",
        "set_property_cover_photo",
      ]),
    );
    const property = await createProperty("10 rue des Photos MCP, Paris");
    const input = {
      id: property.id,
      version: property.version,
      url: "https://images.test/mcp-cover.jpg",
      caption: "Façade fournie pour le test",
      position: 0,
      set_as_cover: true,
      idempotency_key: "mcp-photo-0001",
    };

    const created = await callTool("add_property_photo", input);
    expect(created.body.result?.isError).toBe(false);
    const mutation = created.body.result
      ?.structuredContent as unknown as PhotoMutation;
    expect(mutation).toMatchObject({
      replayed: false,
      docs_version: "1.13.1",
      property: {
        version: 2,
        cover_photo: {
          id: mutation.photo_id,
          author: "agent",
          caption: input.caption,
          is_significant: true,
        },
      },
    });
    expect(mutation.property.photos[0]).toMatchObject({
      id: mutation.photo_id,
      author: "agent",
      url: input.url,
    });

    const replay = await callTool("add_property_photo", input);
    const replayed = replay.body.result
      ?.structuredContent as unknown as PhotoMutation;
    expect(replayed).toMatchObject({
      photo_id: mutation.photo_id,
      replayed: true,
      property: { version: 2 },
    });

    await repository.updateAgentNotes(
      property.id,
      mutation.property.version,
      "Modification postérieure",
    );
    const snapshot = await callTool("add_property_photo", input);
    expect(
      (snapshot.body.result?.structuredContent as unknown as PhotoMutation)
        .property.version,
    ).toBe(2);

    const conflicting = await callTool("add_property_photo", {
      ...input,
      caption: "Corps différent",
    });
    expect(conflicting.body.result?.isError).toBe(true);
    expect(conflicting.body.result?.structuredContent).toMatchObject({
      error: { code: "version_conflict" },
      docs_version: "1.13.1",
    });

    const invalidUrl = await callTool("add_property_photo", {
      ...input,
      url: "http://images.test/insecure.jpg",
      idempotency_key: "mcp-photo-0002",
    });
    expect(invalidUrl.body.result?.isError).toBe(true);
    expect(invalidUrl.body.result?.structuredContent).toMatchObject({
      error: { code: "validation_error" },
    });

    const stale = await callTool("add_property_photo", {
      ...input,
      version: 1,
      url: "https://images.test/stale.jpg",
      idempotency_key: "mcp-photo-0003",
    });
    expect(stale.body.result?.isError).toBe(true);
    expect(stale.body.result?.structuredContent).toMatchObject({
      error: { code: "version_conflict" },
    });
    expect(
      await database.db
        .prepare("SELECT COUNT(*) AS count FROM property_photos")
        .first<{ count: number }>(),
    ).toMatchObject({ count: 1 });
  });

  it("sélectionne seulement une photo associée au bien", async () => {
    let property = await createProperty("12 rue des Photos MCP, Paris");
    property = await addUserPhoto(
      property,
      "https://images.test/first-user.jpg",
    );
    property = await addUserPhoto(
      property,
      "https://images.test/second-user.jpg",
    );
    let other = await createProperty("14 rue des Photos MCP, Paris");
    other = await addUserPhoto(other, "https://images.test/foreign-user.jpg");
    expect(property.photos[0]?.author).toBe("user");

    const selected = await callTool("set_property_cover_photo", {
      id: property.id,
      photo_id: property.photos[1]!.id,
      version: property.version,
    });
    expect(selected.body.result?.isError).toBe(false);
    const selectedProperty = (
      selected.body.result?.structuredContent as unknown as {
        property: PropertyDetail;
      }
    ).property;
    expect(selectedProperty).toMatchObject({
      version: property.version + 1,
      cover_photo: { id: property.photos[1]!.id, author: "user" },
    });

    const unchanged = await callTool("set_property_cover_photo", {
      id: property.id,
      photo_id: property.photos[1]!.id,
      version: selectedProperty.version,
    });
    expect(
      (
        unchanged.body.result?.structuredContent as unknown as {
          property: PropertyDetail;
        }
      ).property.version,
    ).toBe(selectedProperty.version);

    const foreign = await callTool("set_property_cover_photo", {
      id: property.id,
      photo_id: other.photos[0]!.id,
      version: selectedProperty.version,
    });
    expect(foreign.body.result?.isError).toBe(true);
    expect(foreign.body.result?.structuredContent).toMatchObject({
      error: { code: "validation_error" },
    });
    expect((await repository.getProperty(property.id)).cover_photo?.id).toBe(
      property.photos[1]!.id,
    );
  });
});
