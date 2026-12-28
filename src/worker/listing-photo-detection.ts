import type { Author, ListingPhotoDetectionResult } from "../shared/types";
import { listingPhotoDetectionSchema } from "../shared/validation";
import { asString, hashText, now, parseJson, stableJson } from "./db";
import type { Row } from "./db";
import { ConflictError, DomainError, ValidationError } from "./errors";
import { parseWithSchema } from "./http";
import { parseListingPhotos } from "./listing-photo-parser";
import {
  assertSafeUrlSync,
  isBlockedHostname,
  isPublicIpAddress,
  sanitizeUrlForDisplay,
} from "./network-guard";
import type { Repository } from "./repository";

interface FetcherOptions {
  fetcher?: typeof fetch;
  resolveIps?: (hostname: string) => Promise<string[]>;
  blockedDomains?: ReadonlySet<string>;
  now?: () => string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
}

interface FetchOptions {
  headers?: Record<string, string>;
  timeoutMs: number;
}

interface PageResult {
  html: string;
  finalUrl: string;
  status: number;
}

const userAgent = "Taniere-PhotoDetection/1.0";

function responseTooLarge(): DomainError {
  return new DomainError(
    413,
    "listing_detection_response_too_large",
    "La réponse dépasse la taille maximale autorisée",
  );
}

async function fetchWithTimeout(
  fetcher: typeof fetch,
  url: string,
  options: FetchOptions,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    return await fetcher(url, {
      headers: {
        "User-Agent": userAgent,
        ...options.headers,
      },
      credentials: "omit",
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "AbortError" || error.name === "TimeoutError")
    ) {
      throw new DomainError(
        504,
        "listing_detection_timeout",
        "La requête réseau a dépassé le délai autorisé",
      );
    }
    throw new DomainError(
      502,
      "listing_detection_network_error",
      "La requête réseau a échoué",
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readLimitedText(
  response: Response,
  maxBytes: number,
  timeoutMs: number,
): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw responseTooLarge();
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const read = async (): Promise<string> => {
    let total = 0;
    let text = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw responseTooLarge();
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new DomainError(
          504,
          "listing_detection_timeout",
          "La lecture de la réponse a dépassé le délai autorisé",
        ),
      );
    }, timeoutMs);
  });
  try {
    return await Promise.race([read(), timeout]);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function resolveDns(
  hostname: string,
  fetcher: typeof fetch,
): Promise<string[]> {
  const addresses: string[] = [];
  for (const [type, code] of [
    ["A", 1],
    ["AAAA", 28],
  ] as const) {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`;
    const response = await fetchWithTimeout(fetcher, url, {
      headers: { Accept: "application/dns-json" },
      timeoutMs: 5_000,
    });
    if (!response.ok) {
      throw new DomainError(
        502,
        "listing_detection_dns_error",
        "La résolution DNS a échoué",
        { hostname },
      );
    }
    let payload: { Answer?: Array<{ data?: unknown; type?: unknown }> };
    try {
      payload = JSON.parse(await readLimitedText(response, 65_536, 5_000)) as {
        Answer?: Array<{ data?: unknown; type?: unknown }>;
      };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError(
        502,
        "listing_detection_dns_error",
        "La réponse DNS est invalide",
        { hostname },
      );
    }
    for (const answer of payload.Answer ?? []) {
      if (answer.type === code && typeof answer.data === "string") {
        addresses.push(answer.data);
      }
    }
  }
  return addresses;
}

export class ListingPhotoDetectionService {
  private readonly fetcher: typeof fetch;
  private readonly resolveIps: (hostname: string) => Promise<string[]>;
  private readonly blockedDomains: ReadonlySet<string>;
  private readonly now: () => string;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly maxRedirects: number;

  constructor(
    private readonly db: D1Database,
    private readonly repository: Repository,
    options: FetcherOptions = {},
  ) {
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.resolveIps =
      options.resolveIps ?? ((hostname) => resolveDns(hostname, this.fetcher));
    this.blockedDomains = options.blockedDomains ?? new Set();
    this.now = options.now ?? now;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxResponseBytes = options.maxResponseBytes ?? 1_000_000;
    this.maxRedirects = options.maxRedirects ?? 3;
  }

  private async replay(
    key: string,
    requestHash: string,
  ): Promise<ListingPhotoDetectionResult | null> {
    const row = await this.db
      .prepare(
        "SELECT * FROM listing_photo_detections WHERE idempotency_key = ?",
      )
      .bind(key)
      .first<Row>();
    if (!row) return null;
    if (asString(row.request_hash) !== requestHash) {
      throw new ConflictError(
        "Clé d’idempotence déjà utilisée avec un autre corps",
      );
    }
    const stored = parseJson<ListingPhotoDetectionResult | null>(
      row.response_json,
      null,
    );
    if (!stored) {
      throw new ConflictError("Le résultat initial de détection est illisible");
    }
    return { ...stored, replayed: true };
  }

  private async assertResolvedUrl(value: string): Promise<URL> {
    const url = assertSafeUrlSync(value, undefined, this.blockedDomains);
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const literal =
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":");
    if (literal) {
      if (!isPublicIpAddress(hostname)) {
        throw new DomainError(
          403,
          "listing_detection_ssrf_blocked",
          "Cette adresse IP est bloquée par la politique réseau",
          { hostname },
        );
      }
      return url;
    }
    if (isBlockedHostname(hostname, this.blockedDomains)) {
      throw new DomainError(
        403,
        "listing_detection_ssrf_blocked",
        "Ce domaine est bloqué par la politique réseau",
        { hostname },
      );
    }
    const addresses = await this.resolveIps(hostname);
    if (
      addresses.length === 0 ||
      addresses.some((address) => !isPublicIpAddress(address))
    ) {
      throw new DomainError(
        403,
        "listing_detection_ssrf_blocked",
        "La résolution DNS vers une adresse publique a échoué",
        { hostname },
      );
    }
    return url;
  }

  private httpError(response: Response, sourceUrl: string): DomainError {
    const details = {
      http_status: response.status,
      source_url: sanitizeUrlForDisplay(sourceUrl),
    };
    if (response.status === 429) {
      return new DomainError(
        429,
        "listing_detection_quota_exceeded",
        "Le quota du site source est atteint",
        details,
      );
    }
    if (response.status === 404) {
      return new DomainError(
        404,
        "listing_detection_not_found",
        "La page source est introuvable",
        details,
      );
    }
    if (response.status === 401 || response.status === 403) {
      return new DomainError(
        403,
        "listing_detection_blocked",
        "Le site source refuse l’accès à cette page",
        details,
      );
    }
    return new DomainError(
      502,
      "listing_detection_http_error",
      `Le site source a répondu HTTP ${response.status}`,
      details,
    );
  }

  private async fetchPage(sourceUrl: string): Promise<PageResult> {
    let current = sourceUrl;
    for (let redirect = 0; redirect <= this.maxRedirects; redirect += 1) {
      const safe = await this.assertResolvedUrl(current);
      const response = await fetchWithTimeout(this.fetcher, safe.toString(), {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "fr-FR,fr;q=0.8",
        },
        timeoutMs: this.timeoutMs,
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) {
          throw new DomainError(
            502,
            "listing_detection_invalid_redirect",
            "La redirection ne contient aucune destination",
          );
        }
        await response.body?.cancel();
        try {
          current = new URL(location, safe).toString();
        } catch {
          throw new ValidationError("URL de redirection invalide");
        }
        continue;
      }
      if (response.status !== 200) throw this.httpError(response, current);
      const contentType = (
        response.headers.get("content-type") ?? ""
      ).toLowerCase();
      if (
        contentType &&
        !contentType.startsWith("text/html") &&
        !contentType.startsWith("application/xhtml+xml")
      ) {
        throw new DomainError(
          415,
          "listing_detection_invalid_content",
          "La réponse n’est pas une page HTML",
          { source_url: sanitizeUrlForDisplay(current) },
        );
      }
      return {
        html: await readLimitedText(
          response,
          this.maxResponseBytes,
          this.timeoutMs,
        ),
        finalUrl: safe.toString(),
        status: response.status,
      };
    }
    throw new DomainError(
      403,
      "listing_detection_redirect_blocked",
      "Le nombre maximal de redirections est atteint",
    );
  }

  async detect(
    input: unknown,
    author: Author,
  ): Promise<ListingPhotoDetectionResult> {
    const valid = parseWithSchema(input, listingPhotoDetectionSchema);
    const requestHash = await hashText(stableJson({ input: valid, author }));
    const key = valid.idempotency_key;
    const existing = await this.replay(key, requestHash);
    if (existing) return existing;

    const property = await this.repository.getProperty(valid.id);
    if (valid.url_id) {
      const listing = property.urls.find((url) => url.id === valid.url_id);
      if (!listing) {
        throw new ValidationError(
          "L’annonce source n’appartient pas à ce bien",
        );
      }
      if (new URL(valid.url).toString() !== new URL(listing.url).toString()) {
        throw new ValidationError(
          "L’URL fournie ne correspond pas à l’annonce source sélectionnée",
        );
      }
    }

    const page = await this.fetchPage(valid.url);
    const parsed = parseListingPhotos(
      page.html,
      page.finalUrl,
      this.blockedDomains,
      valid.max_urls,
    );
    const warnings = [...parsed.warnings];
    if (parsed.candidates.length === 0) {
      warnings.push("Aucune photo candidate n’a été détectée sur cette page.");
    }
    const result: ListingPhotoDetectionResult = {
      detection_id: crypto.randomUUID(),
      property_id: valid.id,
      url_id: valid.url_id,
      source_url: sanitizeUrlForDisplay(valid.url),
      final_url: sanitizeUrlForDisplay(page.finalUrl),
      http_status: page.status,
      detected_at: this.now(),
      author,
      warnings,
      candidates: parsed.candidates,
      replayed: false,
    };
    try {
      await this.db
        .prepare(
          `INSERT INTO listing_photo_detections (
            id, property_id, url_id, source_url, final_url, http_status, author,
            idempotency_key, request_hash, response_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          result.detection_id,
          result.property_id,
          result.url_id,
          result.source_url,
          result.final_url,
          result.http_status,
          result.author,
          key,
          requestHash,
          JSON.stringify(result),
          result.detected_at,
        )
        .run();
    } catch (error) {
      const concurrent = await this.replay(key, requestHash);
      if (concurrent) return concurrent;
      throw error;
    }
    return result;
  }
}
