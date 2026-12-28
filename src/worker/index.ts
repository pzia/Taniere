import { handleApi } from "./api";
import { errorResponse, securityHeaders } from "./http";
import type { Env } from "./env";
import { handleMcp } from "./mcp";
import { RateLimiter } from "./rate-limiter";
import { Repository } from "./repository";
import { mobilityProviderKey } from "./mobility";
import { travelEngineVersions } from "../shared/travel-context";
import { consumeTravelMessage } from "./travel-consumer";
import type { TravelQueueMessage } from "./travel";

export { RateLimiter };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const repository = new Repository(
      env.DB,
      env.TRAVEL_QUEUE,
      mobilityProviderKey(env),
      travelEngineVersions(env),
    );
    let response: Response;
    try {
      const pathname = new URL(request.url).pathname;
      if (pathname === "/mcp" || pathname.startsWith("/mcp/")) {
        response = await handleMcp(request, env, repository);
      } else if (pathname.startsWith("/api/")) {
        response = await handleApi(request, env, repository);
      } else {
        response = await env.ASSETS.fetch(request);
      }
    } catch (error) {
      response = errorResponse(error);
    }
    return securityHeaders(request, response);
  },

  async queue(
    batch: MessageBatch<TravelQueueMessage>,
    env: Env,
  ): Promise<void> {
    const repository = new Repository(
      env.DB,
      env.TRAVEL_QUEUE,
      mobilityProviderKey(env),
      travelEngineVersions(env),
    );
    for (const message of batch.messages) {
      try {
        await consumeTravelMessage(message.body, env, repository);
        message.ack();
      } catch (error) {
        console.error(
          "Travel job failure",
          error instanceof Error ? error.name : "unknown",
        );
        message.retry();
      }
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await new Repository(
      env.DB,
      env.TRAVEL_QUEUE,
      mobilityProviderKey(env),
      travelEngineVersions(env),
    ).reconcileTravelJobs();
  },
};
