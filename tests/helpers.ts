import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";
import type { Property, PropertyFilters } from "../src/shared/types";
import type { Env } from "../src/worker/env";

export async function createTestDatabase(): Promise<{
  db: D1Database;
  dispose: () => Promise<void>;
}> {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "test",
          compatibilityDate: "2026-08-06",
          manifest: {
            mainModule: "index.mjs",
            modulesRoot: "/",
            modules: {
              "index.mjs": {
                type: "esm",
                contents:
                  "export default { fetch() { return new Response('ok'); } }",
              },
            },
          },
          env: { DB: { type: "d1", name: "DB" } },
        },
      },
    ],
  });
  const db = await mf.getD1Database("DB");
  const migrationFiles = (
    await readdir(new URL("../migrations/", import.meta.url))
  )
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const statements: string[] = [];
  for (const file of migrationFiles) {
    const migration = await readFile(
      new URL(`../migrations/${file}`, import.meta.url),
      "utf8",
    );
    for (const statement of migration.split(";")) {
      const sql = statement.trim();
      if (!sql || sql.startsWith("PRAGMA")) continue;
      statements.push(sql);
    }
  }
  await db.batch(statements.map((sql) => db.prepare(sql)));
  return { db, dispose: () => mf.dispose() };
}

export function testCredentialsKek(): string {
  return Buffer.alloc(32, 7).toString("base64url");
}

export function testEnv(db: D1Database, passwordHash = ""): Env {
  const rateLimiter = {
    idFromName: () => ({ name: "global" }),
    get: () => ({
      fetch: async () =>
        Response.json({ allowed: true, remaining: 99, retryAfter: 60 }),
    }),
  };
  return {
    DB: db,
    RATE_LIMITER: rateLimiter,
    AUTH_PASSWORD_HASH: passwordHash,
    CREDENTIALS_KEK: testCredentialsKek(),
    PRIM_API_KEY: "test",
    PRIM_BASE_URL: "https://prim.invalid/marketplace/v2/navitia",
    PRIM_WALK_VERIFIED: "false",
    TRAVEL_PROVIDER: "prim",
    API_VERSION: "1.13.1",
    DOCS_VERSION: "1.13.1",
    ENVIRONMENT: "test",
    MAX_ACTIVE_DESTINATIONS: "10",
    TRAVEL_CACHE_TTL_SECONDS: "604800",
    GEOCODE_CACHE_TTL_SECONDS: "604800",
    DVF_TIMEOUT_MS: "10000",
    DVF_EXTRACT_TTL_SECONDS: "604800",
  } as unknown as Env;
}

export function propertyFactory(overrides: Partial<Property> = {}): Property {
  return {
    id: crypto.randomUUID(),
    numeric_id: 1,
    version: 1,
    status_code: "to_visit",
    status_label: "À visiter",
    status_color: "#177245",
    is_candidate: true,
    address_label: "12 rue de l’Exemple, Paris",
    price_eur: 850_000,
    surface_m2: 75,
    bedrooms: 2,
    bedrooms_status: "confirmed",
    service_rooms: null,
    convertible_rooms: null,
    living_room_m2: 28,
    ceiling_height_m: null,
    building_year: null,
    description: null,
    user_notes: "",
    agent_notes: "",
    agent_notes_last_writer: "user",
    merged_into_property_id: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    location: null,
    cover_photo: null,
    metadata: [],
    urls: [],
    travel: [],
    ...overrides,
  };
}

export function filtersFactory(
  overrides: Partial<PropertyFilters> = {},
): PropertyFilters {
  return {
    candidates_only: true,
    destination_limits: [],
    travel_context: "default",
    sort: "updated_desc",
    ...overrides,
  };
}
