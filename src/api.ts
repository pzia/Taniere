import type { PropertyFilters } from "./shared/types";

let csrfToken = "";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

interface ApiOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  skipAuthEvent?: boolean;
}

export async function api<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.body !== undefined)
    headers.set("Content-Type", "application/json");
  if (options.method && options.method !== "GET")
    headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: "same-origin",
  });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const error = (
      body && typeof body === "object" && "error" in body ? body.error : null
    ) as { message?: string; code?: string; details?: unknown } | null;
    if (response.status === 401 && !options.skipAuthEvent)
      window.dispatchEvent(new Event("taniere:unauthorized"));
    throw new ApiError(
      error?.message ?? `Erreur HTTP ${response.status}`,
      response.status,
      error?.code ?? "http_error",
      error?.details,
    );
  }
  return body as T;
}

export async function authStatus(): Promise<{ setupRequired: boolean }> {
  return api<{ setupRequired: boolean }>("/api/auth/status", {
    skipAuthEvent: true,
  });
}

export async function setup(
  password: string,
  confirmPassword: string,
): Promise<void> {
  const result = await api<{ csrfToken: string }>("/api/auth/setup", {
    method: "POST",
    body: { password, confirmPassword },
    skipAuthEvent: true,
  });
  setCsrfToken(result.csrfToken);
}

export async function login(password: string): Promise<void> {
  const result = await api<{ csrfToken: string }>("/api/auth/login", {
    method: "POST",
    body: { password },
    skipAuthEvent: true,
  });
  setCsrfToken(result.csrfToken);
}

export async function restoreSession(): Promise<boolean> {
  try {
    const result = await api<{ csrfToken: string }>("/api/auth/session", {
      skipAuthEvent: true,
    });
    setCsrfToken(result.csrfToken);
    return true;
  } catch {
    setCsrfToken("");
    return false;
  }
}

export async function logout(): Promise<void> {
  try {
    await api("/api/auth/logout", { method: "POST", body: {} });
  } finally {
    setCsrfToken("");
  }
}

export function propertyListPath(filters: PropertyFilters): string {
  return `/api/properties?filters=${encodeURIComponent(JSON.stringify(filters))}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Erreur inattendue";
}
