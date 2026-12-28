export type PrimFailureCategory =
  "authentication" | "quota" | "filtering" | "unavailable" | "upstream";

export interface PrimDiagnostic {
  timestamp: string;
  environment: string;
  method: "GET";
  url: string;
  authentication_header: "apikey";
  credential_present: boolean;
  credential_source: "encrypted_credentials" | "environment";
  category: PrimFailureCategory;
  status: number | null;
  content_type: string | null;
  headers: Record<string, string>;
  body_excerpt: string | null;
  body_truncated: boolean;
}

export interface PrimBodyExcerpt {
  text: string;
  truncated: boolean;
}

const MAX_BODY_BYTES = 2048;
const MAX_BODY_CHARACTERS = 500;
const MAX_HEADER_CHARACTERS = 200;
const SENSITIVE_NAME =
  /(?:api[_-]?key|apikey|token|secret|password|passwd|cookie|authorization|auth)/i;
const SENSITIVE_ASSIGNMENT =
  /(["']?(?:api[_-]?key|apikey|token|secret|password|passwd|cookie|authorization|auth)["']?\s*[:=]\s*["']?)([^"'\s,;}&]+)/gi;
const SENSITIVE_QUOTED_ASSIGNMENT =
  /(["']?(?:api[_-]?key|apikey|token|secret|password|passwd|cookie|authorization|auth)["']?\s*[:=]\s*["'])[^"']*(["'])/gi;

export function sanitizePrimText(
  value: string,
  maxCharacters = MAX_BODY_CHARACTERS,
): string {
  const redacted = value
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi, "$1[redacted]")
    .replace(SENSITIVE_QUOTED_ASSIGNMENT, "$1[redacted]$2")
    .replace(SENSITIVE_ASSIGNMENT, "$1[redacted]");
  return redacted.slice(0, maxCharacters);
}

export function sanitizePrimUrl(value: string): string {
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (SENSITIVE_NAME.test(key)) url.searchParams.set(key, "[redacted]");
    }
    return url.toString();
  } catch {
    return "[invalid-url]";
  }
}

export function primDiagnosticHeaders(
  headers: Headers,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of headers) {
    const lower = name.toLowerCase();
    if (
      lower === "cf-ray" ||
      lower === "cf-mitigated" ||
      lower === "navitia-request-id" ||
      lower.startsWith("x-ratelimit-")
    ) {
      result[lower] = sanitizePrimText(value, MAX_HEADER_CHARACTERS);
    }
  }
  return result;
}

export function classifyPrimFailure(
  status: number,
  headers: Headers,
  body: string,
): PrimFailureCategory {
  if (status === 401) return "authentication";
  if (status === 429) return "quota";
  if (status >= 500) return "unavailable";
  if (status === 403) {
    const mitigated = headers.get("cf-mitigated");
    const contentType = headers.get("content-type") ?? "";
    if (
      (mitigated !== null && mitigated.toLowerCase() !== "false") ||
      contentType.toLowerCase().includes("text/html") ||
      /cloudflare|attention required|challenge|blocked|access denied/i.test(
        body,
      )
    ) {
      return "filtering";
    }
    if (
      /api[_ -]?key|apikey|token|unauthorized|authentication|invalid.*key|forbidden/i.test(
        body,
      )
    ) {
      return "authentication";
    }
  }
  return "upstream";
}

export async function readPrimBodyExcerpt(
  response: Response,
): Promise<PrimBodyExcerpt> {
  if (!response.body) {
    const text = await response.text();
    return {
      text: sanitizePrimText(text),
      truncated: text.length > MAX_BODY_CHARACTERS,
    };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (total < MAX_BODY_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      const remaining = MAX_BODY_BYTES - total;
      const chunk =
        value.byteLength > remaining ? value.slice(0, remaining) : value;
      chunks.push(chunk);
      total += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) {
        truncated = true;
        await reader.cancel();
        break;
      }
    }
    if (total >= MAX_BODY_BYTES && !truncated) {
      truncated = true;
      await reader.cancel();
    }
  } catch {
    truncated = true;
    try {
      await reader.cancel();
    } catch {
      void 0;
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const decoded = new TextDecoder().decode(bytes);
  const text = sanitizePrimText(decoded);
  return {
    text,
    truncated: truncated || decoded.length > MAX_BODY_CHARACTERS,
  };
}
