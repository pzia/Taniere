import type { Env } from "./env";
import { DomainError } from "./errors";
import type { Repository } from "./repository";
import { PrimService } from "./travel";
import type { MobilityProvider } from "./travel";

const PRIM_PROVIDER_KEY = "prim:base_schedule";

function assertProvider(env: Env): void {
  if (env.TRAVEL_PROVIDER && env.TRAVEL_PROVIDER !== "prim") {
    throw new DomainError(
      500,
      "mobility_provider_invalid",
      "Seul le fournisseur PRIM est activé",
    );
  }
}

export function mobilityProviderKey(env: Env): string {
  assertProvider(env);
  return PRIM_PROVIDER_KEY;
}

export function createMobilityProvider(
  env: Env,
  repository: Repository,
): MobilityProvider {
  assertProvider(env);
  return new PrimService(env, repository);
}
