import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyPhotosPanel } from "../src/components/PropertyPhotosPanel";
import type {
  ListingPhotoDetectionResult,
  PropertyDetail,
} from "../src/shared/types";
import { propertyCreateSchema } from "../src/shared/validation";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import { handleApi } from "../src/worker/api";
import { errorResponse } from "../src/worker/http";
import { ListingPhotoDetectionService } from "../src/worker/listing-photo-detection";
import { handleMcp } from "../src/worker/mcp";
import { parseBlockedDomains } from "../src/worker/network-guard";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let property: PropertyDetail;
let service: ListingPhotoDetectionService;
let calls: string[];

const html = `
<html><head><meta property="og:image" content="https://images.test/photo.jpg"></head>
<body><img src="/second.jpg" alt="Deuxième photo"></body></html>
`;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  env.LISTING_PHOTO_BLOCKED_DOMAINS = "blocked.test";
  repository = new Repository(database.db);
  property = await repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "Fixture détection photo",
      price_eur: 600_000,
      surface_m2: 60,
      bedrooms: null,
      bedrooms_status: "unknown",
      urls: ["https://listings.test/apartment"],
    }),
    "user",
  );
  calls = [];
  const fetcher = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    if (url === "https://listings.test/apartment") {
      return new Response(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    if (url === "https://listings.test/redirect") {
      return new Response(null, {
        status: 302,
        headers: { Location: "https://listings.test/apartment" },
      });
    }
    if (url === "https://listings.test/unsafe-redirect") {
      return new Response(null, {
        status: 302,
        headers: { Location: "https://127.0.0.1/admin" },
      });
    }
    if (url === "https://listings.test/quota") {
      return new Response("quota", { status: 429 });
    }
    if (url === "https://listings.test/timeout") {
      throw new DOMException("Aborted", "AbortError");
    }
    if (url === "https://listings.test/large") {
      return new Response("x".repeat(2_000), {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    }
    if (url === "https://listings.test/json") {
      return new Response("{}", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`URL inattendue: ${url}`);
  };
  service = new ListingPhotoDetectionService(database.db, repository, {
    fetcher: fetcher as typeof fetch,
    resolveIps: async (hostname) =>
      hostname === "private.test" ? ["127.0.0.1"] : ["93.184.216.34"],
    blockedDomains: parseBlockedDomains("blocked.test"),
    now: () => "2026-12-28T18:00:00.000Z",
    maxResponseBytes: 1_000,
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await database?.dispose();
});

function input(
  url = "https://listings.test/apartment",
  key = "detect-test-0001",
) {
  return {
    id: property.id,
    url,
    url_id:
      url === "https://listings.test/apartment" ? property.urls[0]!.id : null,
    max_urls: 20,
    idempotency_key: key,
  };
}

describe("détection de photos avec blacklist et idempotence", () => {
  it("retourne les candidats sans modifier le bien et rejoue sans réseau", async () => {
    const before = await repository.getProperty(property.id);
    const maximumKey = "d".repeat(200);
    const result = await service.detect(input(undefined, maximumKey), "agent");
    expect(result).toMatchObject({
      property_id: property.id,
      url_id: property.urls[0]!.id,
      source_url: "https://listings.test/apartment",
      final_url: "https://listings.test/apartment",
      http_status: 200,
      detected_at: "2026-12-28T18:00:00.000Z",
      author: "agent",
      replayed: false,
    });
    expect(result.candidates.map((candidate) => candidate.url)).toEqual([
      "https://images.test/photo.jpg",
      "https://listings.test/second.jpg",
    ]);
    expect(calls).toEqual(["https://listings.test/apartment"]);
    const after = await repository.getProperty(property.id);
    expect(after.version).toBe(before.version);
    expect(after.photos).toEqual([]);
    expect(after.cover_photo).toBeNull();

    const replay = await service.detect(input(undefined, maximumKey), "agent");
    expect(replay).toMatchObject({
      detection_id: result.detection_id,
      detected_at: result.detected_at,
      replayed: true,
    });
    expect(calls).toHaveLength(1);
    await expect(
      service.detect({ ...input(undefined, maximumKey), max_urls: 1 }, "agent"),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls).toHaveLength(1);
  });

  it("revérifie chaque redirection et bloque les cibles privatives", async () => {
    const redirected = await service.detect(
      input("https://listings.test/redirect", "detect-redirect-0001"),
      "user",
    );
    expect(redirected.final_url).toBe("https://listings.test/apartment");
    expect(calls).toEqual([
      "https://listings.test/redirect",
      "https://listings.test/apartment",
    ]);

    calls = [];
    await expect(
      service.detect(
        input("https://listings.test/unsafe-redirect", "detect-unsafe-0001"),
        "user",
      ),
    ).rejects.toMatchObject({ code: "listing_detection_ssrf_blocked" });
    expect(calls).toEqual(["https://listings.test/unsafe-redirect"]);

    calls = [];
    for (const url of [
      "https://127.0.0.1/admin",
      "https://private.test/admin",
      "https://blocked.test/admin",
    ]) {
      await expect(
        service.detect(input(url, `detect-block-${url.length}`), "user"),
      ).rejects.toMatchObject({
        code: "listing_detection_ssrf_blocked",
      });
    }
    expect(calls).toEqual([]);
  });

  it("distingue quota, timeout, taille et contenu invalide", async () => {
    await expect(
      service.detect(
        input("https://listings.test/quota", "detect-quota-0001"),
        "user",
      ),
    ).rejects.toMatchObject({ code: "listing_detection_quota_exceeded" });
    await expect(
      service.detect(
        input("https://listings.test/timeout", "detect-timeout-0001"),
        "user",
      ),
    ).rejects.toMatchObject({ code: "listing_detection_timeout" });
    await expect(
      service.detect(
        input("https://listings.test/large", "detect-large-0001"),
        "user",
      ),
    ).rejects.toMatchObject({ code: "listing_detection_response_too_large" });
    const slowService = new ListingPhotoDetectionService(
      database.db,
      repository,
      {
        fetcher: async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("<html>"));
              },
            }),
            { headers: { "Content-Type": "text/html" } },
          ),
        resolveIps: async () => ["93.184.216.34"],
        timeoutMs: 20,
      },
    );
    await expect(
      slowService.detect(
        input("https://listings.test/slow", "detect-slow-0001"),
        "user",
      ),
    ).rejects.toMatchObject({ code: "listing_detection_timeout" });
    await expect(
      service.detect(
        input("https://listings.test/json", "detect-json-0001"),
        "user",
      ),
    ).rejects.toMatchObject({ code: "listing_detection_invalid_content" });
    await expect(
      service.detect(
        input(
          "https://listings.test/apartment?token=secret",
          "detect-secret-0001",
        ),
        "user",
      ),
    ).rejects.toThrow(/paramètres sensibles/);
  });

  it("conserve le lien de détection lors de la confirmation utilisateur", async () => {
    const result = await service.detect(
      input("https://listings.test/apartment", "detect-confirm-0001"),
      "agent",
    );
    const candidate = result.candidates[0]!;
    const updated = await repository.addPhoto(
      property.id,
      {
        version: property.version,
        url_id: property.urls[0]!.id,
        detection_id: result.detection_id,
        url: candidate.url,
        caption: "Photo confirmée",
        position: 0,
      },
      { author: "user" },
    );
    expect(updated.photos[0]).toMatchObject({
      url: candidate.url,
      detection_id: result.detection_id,
      author: "user",
    });
    expect(updated.cover_photo).toBeNull();
    const detection = await database.db
      .prepare("SELECT * FROM listing_photo_detections WHERE id = ?")
      .bind(result.detection_id)
      .first<Record<string, unknown>>();
    expect(detection?.confirmed_by).toBe("user");
    expect(detection?.confirmed_at).not.toBeNull();

    await expect(
      repository.addPhoto(
        property.id,
        {
          version: updated.version,
          url_id: null,
          detection_id: result.detection_id,
          url: "https://images.test/not-detected.jpg",
          caption: "URL étrangère",
          position: 1,
        },
        { author: "user" },
      ),
    ).rejects.toThrow(/candidat/);
  });
});

describe("interfaces UI et MCP de détection", () => {
  function stubNetwork() {
    calls = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
        const type = new URL(url).searchParams.get("type");
        return Response.json({
          Answer: [
            { type: 5, data: "alias.invalid" },
            {
              type: type === "A" ? 1 : 28,
              data: type === "A" ? "93.184.216.34" : "2001:4860:4860::8888",
            },
          ],
        });
      }
      if (url === "https://listings.test/apartment") {
        return new Response(html, {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      throw new Error(`URL inattendue: ${url}`);
    });
  }

  async function callApi(request: Request): Promise<Response> {
    try {
      return await handleApi(request, env, repository);
    } catch (error) {
      return errorResponse(error);
    }
  }

  it("expose les mêmes candidats via REST et MCP sans écriture ni rejeu réseau", async () => {
    stubNetwork();
    const auth = new AuthService(database.db, env);
    const secret = (await auth.createAgentKey("detection-interface-test"))
      .secret;
    const detectInput = {
      ...input(),
      idempotency_key: "detect-mcp-0001",
    };
    const mcpDetect = () =>
      handleMcp(
        new Request("https://taniere.test/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${secret}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
              name: "detect_listing_photo_urls",
              arguments: detectInput,
            },
          }),
        }),
        env,
        repository,
      );
    const mcpResponse = await mcpDetect();
    const mcpBody = (await mcpResponse.json()) as {
      result?: {
        structuredContent?: { detection?: ListingPhotoDetectionResult };
      };
    };
    const mcpDetection = mcpBody.result?.structuredContent?.detection;
    if (!mcpDetection) throw new Error("Détection MCP absente");
    expect(mcpDetection.candidates.map((candidate) => candidate.url)).toEqual([
      "https://images.test/photo.jpg",
      "https://listings.test/second.jpg",
    ]);

    const toolsResponse = await handleMcp(
      new Request("https://taniere.test/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      }),
      env,
      repository,
    );
    const toolsBody = (await toolsResponse.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    expect(toolsBody.result?.tools).toHaveLength(33);
    expect(toolsBody.result?.tools?.map((tool) => tool.name)).toContain(
      "detect_listing_photo_urls",
    );

    const password = "mot-de-passe-test";
    const session = await auth.setup(
      new Request("https://taniere.test/api/auth/setup", {
        method: "POST",
        headers: { Origin: "https://taniere.test" },
      }),
      password,
      password,
    );
    const cookie = session.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; ");
    const uiResponse = await callApi(
      new Request(
        `https://taniere.test/api/properties/${property.id}/photo-detections`,
        {
          method: "POST",
          headers: {
            Origin: "https://taniere.test",
            Cookie: cookie,
            "Content-Type": "application/json",
            "X-CSRF-Token": session.csrfToken,
          },
          body: JSON.stringify({
            url: "https://listings.test/apartment",
            url_id: property.urls[0]!.id,
            max_urls: 20,
            idempotency_key: "detect-ui-0001",
          }),
        },
      ),
    );
    expect(uiResponse.status).toBe(201);
    const uiBody = (await uiResponse.json()) as {
      detection: ListingPhotoDetectionResult;
    };
    expect(uiBody.detection.author).toBe("user");
    expect(
      uiBody.detection.candidates.map((candidate) => candidate.url),
    ).toEqual(mcpDetection.candidates.map((candidate) => candidate.url));
    const current = await repository.getProperty(property.id);
    expect(current.version).toBe(property.version);
    expect(current.photos).toEqual([]);
    expect(current.cover_photo).toBeNull();

    const callCount = calls.length;
    const replayResponse = await mcpDetect();
    const replayBody = (await replayResponse.json()) as {
      result?: {
        structuredContent?: { detection?: ListingPhotoDetectionResult };
      };
    };
    expect(replayBody.result?.structuredContent?.detection).toMatchObject({
      detection_id: mcpDetection.detection_id,
      replayed: true,
    });
    expect(calls).toHaveLength(callCount);
  });

  it("présente le bouton de détection sans miniature avant le clic", () => {
    const markup = renderToStaticMarkup(
      createElement(PropertyPhotosPanel, {
        property,
        onChanged: () => undefined,
      }),
    );
    expect(markup).toContain("Détecter les photos de toutes les annonces (1)");
    expect(markup).toContain("Toutes les annonces associées (1)");
    expect(markup).toContain("Nombre maximal d’URL par annonce");
    expect(markup).not.toContain("URL HTTPS de la page");
    expect(markup).not.toContain("Tout sélectionner");
    expect(markup).not.toContain("<img");
  });
});
