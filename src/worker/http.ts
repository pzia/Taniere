import { ZodError } from "zod";
import type { ZodTypeAny, output } from "zod";
import { DomainError, ValidationError } from "./errors";
import type { ApiErrorBody } from "../shared/types";

export const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
};

export function securityHeaders(
  request: Request,
  response: Response,
): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "geolocation=(), camera=(), microphone=()");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.openstreetmap.org; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  if (
    new URL(request.url).pathname.startsWith("/api/") ||
    new URL(request.url).pathname === "/mcp"
  ) {
    headers.set("Cache-Control", "no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function json(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof DomainError) {
    const body: ApiErrorBody = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    };
    return json(body, error.status);
  }
  console.error(
    "Unhandled request error",
    error instanceof Error ? error.name : "unknown",
  );
  return json(
    {
      error: { code: "internal_error", message: "Erreur interne" },
    } satisfies ApiErrorBody,
    500,
  );
}

export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > 65_536)
    throw new ValidationError("Corps de requête trop volumineux");
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new ValidationError("Content-Type application/json requis");
  }
  try {
    const text = await request.text();
    if (text.length > 65_536)
      throw new ValidationError("Corps de requête trop volumineux");
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new ValidationError("JSON invalide");
  }
}

export async function readValidated<S extends ZodTypeAny>(
  request: Request,
  schema: S,
): Promise<output<S>> {
  return parseWithSchema(await readJson(request), schema);
}

export function parseWithSchema<S extends ZodTypeAny>(
  value: unknown,
  schema: S,
): output<S> {
  try {
    return schema.parse(value) as output<S>;
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ValidationError(
        "Validation des données impossible",
        error.flatten(),
      );
    }
    throw error;
  }
}

export function verifyOrigin(request: Request): void {
  const origin = request.headers.get("Origin");
  if (!origin) return;
  const expected = new URL(request.url);
  try {
    if (new URL(origin).host !== expected.host)
      throw new DomainError(
        403,
        "invalid_origin",
        "Origine de requête refusée",
      );
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError(403, "invalid_origin", "Origine de requête refusée");
  }
}

export function getBearer(request: Request): string {
  const authorization = request.headers.get("Authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,60})$/.exec(authorization);
  if (!match?.[1])
    throw new DomainError(401, "unauthorized", "Bearer MCP invalide");
  return match[1];
}
