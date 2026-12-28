import { describe, expect, it } from "vitest";
import type { Env } from "../src/worker/env";
import {
  createMobilityProvider,
  mobilityProviderKey,
} from "../src/worker/mobility";
import type { Repository } from "../src/worker/repository";
import { PrimService } from "../src/worker/travel";

const env = {
  PRIM_BASE_URL: "https://prim.example/marketplace/v2/navitia",
} as Env;

describe("fabrique de mobilité PRIM unique", () => {
  it("utilise PRIM par défaut avec la clé de cache base_schedule", () => {
    expect(createMobilityProvider(env, {} as Repository)).toBeInstanceOf(
      PrimService,
    );
    expect(mobilityProviderKey(env)).toBe("prim:base_schedule");
  });

  it("refuse explicitement le fournisseur BAN/MOTIS", () => {
    const legacy = { ...env, TRAVEL_PROVIDER: "ban-motis" } as unknown as Env;
    expect(() => createMobilityProvider(legacy, {} as Repository)).toThrowError(
      expect.objectContaining({ code: "mobility_provider_invalid" }),
    );
    expect(() => mobilityProviderKey(legacy)).toThrowError(
      expect.objectContaining({ code: "mobility_provider_invalid" }),
    );
  });
});
