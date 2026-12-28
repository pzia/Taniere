import { describe, expect, it } from "vitest";
import { BanMotisService } from "../src/worker/ban-motis";
import type { Env } from "../src/worker/env";
import {
  createMobilityProvider,
  mobilityProviderKey,
} from "../src/worker/mobility";
import type { Repository } from "../src/worker/repository";

const env = {
  MOTIS_ENGINE_VERSION: "v2.11.4",
  MOTIS_GTFS_VERSION: "gtfs-test",
  MOTIS_OSM_VERSION: "osm-test",
  GEOPF_DATA_VERSION: "2026-12-28",
} as Env;

describe("fabrique de mobilité sans repli PRIM", () => {
  it("utilise BAN/MOTIS par défaut et versionne sa clé", () => {
    expect(createMobilityProvider(env, {} as Repository)).toBeInstanceOf(
      BanMotisService,
    );
    expect(mobilityProviderKey(env)).toBe(
      "ban-motis:v2.11.4:gtfs-test:osm-test:2026-12-28",
    );
  });

  it("refuse explicitement l’ancien fournisseur PRIM", () => {
    const legacy = { ...env, TRAVEL_PROVIDER: "prim" } as unknown as Env;
    expect(() => createMobilityProvider(legacy, {} as Repository)).toThrowError(
      expect.objectContaining({ code: "mobility_provider_invalid" }),
    );
    expect(() => mobilityProviderKey(legacy)).toThrowError(
      expect.objectContaining({ code: "mobility_provider_invalid" }),
    );
  });
});
