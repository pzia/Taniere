import { BanMotisService, banMotisProviderKey } from "./ban-motis";
import type { Env } from "./env";
import { DomainError } from "./errors";
import type { Repository } from "./repository";
import type { MobilityProvider } from "./travel";

function assertProvider(env: Env): void {
  if (env.TRAVEL_PROVIDER && env.TRAVEL_PROVIDER !== "ban-motis") {
    throw new DomainError(
      500,
      "mobility_provider_invalid",
      "Seul le fournisseur BAN/MOTIS est activé",
    );
  }
}

export function mobilityProviderKey(env: Env): string {
  assertProvider(env);
  return banMotisProviderKey(env);
}

export function createMobilityProvider(
  env: Env,
  repository: Repository,
): MobilityProvider {
  assertProvider(env);
  return new BanMotisService(env, repository);
}
