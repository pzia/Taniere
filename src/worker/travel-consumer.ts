import { now } from "./db";
import type { Env } from "./env";
import { createMobilityProvider, mobilityProviderKey } from "./mobility";
import type { Repository } from "./repository";
import type { TravelQueueMessage, TravelResult } from "./travel";
import type { TravelMode } from "../shared/types";

export async function consumeTravelMessage(
  message: TravelQueueMessage,
  env: Env,
  repository: Repository,
): Promise<void> {
  const running = await repository.markTravelJobRunning(message.id);
  if (!running) return;
  const currentProviderKey = mobilityProviderKey(env);
  if ((running.provider_key ?? "prim:base_schedule") !== currentProviderKey) {
    await env.DB.prepare(
      "UPDATE travel_jobs SET status = 'done', last_error = ?, updated_at = ? WHERE id = ?",
    )
      .bind("Version du fournisseur de mobilité obsolète", now(), message.id)
      .run();
    return;
  }
  const service = createMobilityProvider(env, repository);
  const results: TravelResult[] = [];
  for (const mode of ["walk", "transit"] as TravelMode[]) {
    const cached = await repository.getValidTravelResult(running, mode);
    if (cached) {
      results.push(cached);
      continue;
    }
    const result = await service.computeMode(
      { ...running, status: "running", attempts: running.attempts + 1 },
      mode,
    );
    results.push(result);
    await repository.recordTravelResult(
      running,
      result,
      Number(env.TRAVEL_CACHE_TTL_SECONDS),
    );
  }
  const failed = results.every((result) => result.status === "error");
  const errors = results
    .map((result) =>
      result.error_message
        ? `${result.error_code ? `${result.error_code} : ` : ""}${result.error_message}`
        : null,
    )
    .filter(Boolean)
    .join(" ; ")
    .slice(0, 1000);
  await env.DB.prepare(
    "UPDATE travel_jobs SET status = ?, last_error = ?, updated_at = ? WHERE id = ?",
  )
    .bind(failed ? "failed" : "done", errors || null, now(), message.id)
    .run();
}
