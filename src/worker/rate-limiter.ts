import { DurableObject } from "cloudflare:workers";

interface RateLimitRequest {
  key: string;
  limit: number;
  windowSeconds: number;
}

export class RateLimiter extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST")
      return new Response("Method not allowed", { status: 405 });
    const input = (await request.json()) as RateLimitRequest;
    const now = Date.now();
    const windowStart = now - input.windowSeconds * 1000;
    const stored = await this.ctx.storage.get<number[]>(`hits:${input.key}`);
    const hits = (stored ?? []).filter((timestamp) => timestamp > windowStart);
    const allowed = hits.length < input.limit;
    if (allowed) hits.push(now);
    await this.ctx.storage.put(`hits:${input.key}`, hits);
    return Response.json({
      allowed,
      remaining: Math.max(0, input.limit - hits.length),
      retryAfter: input.windowSeconds,
    });
  }
}
