import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const html = readFileSync(
  new URL("../prototypes/prim-playground.html", import.meta.url),
  "utf8",
);
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];

interface PrimResult {
  ok: boolean;
  status: number;
  url: string;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
}

interface PrimResponse {
  ok: boolean;
  status: number;
  headers: Headers;
  text(): Promise<string>;
}

type BuildUrl = (
  operation: string,
  values: Record<string, string | boolean>,
) => URL;

type RequestPrim = (input: {
  token: string;
  operation: string;
  values: Record<string, string | boolean>;
  fetchImpl: (input: string, init?: RequestInit) => Promise<PrimResponse>;
  timeoutMs?: number;
}) => Promise<PrimResult>;

function loadPlayground() {
  if (!script) throw new Error("Script autonome introuvable");
  const context = vm.createContext({
    URL,
    URLSearchParams,
    AbortController,
    Headers,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(script, context);
  return {
    buildPrimUrl: vm.runInContext("buildPrimUrl", context) as BuildUrl,
    requestPrim: vm.runInContext("requestPrim", context) as RequestPrim,
  };
}

describe("prototype PRIM autonome", () => {
  it("construit une recherche de lieux sur le domaine PRIM fixe", () => {
    const { buildPrimUrl } = loadPlayground();
    const url = buildPrimUrl("places", { q: "Tour Eiffel", count: "5" });
    expect(url.origin).toBe("https://prim.iledefrance-mobilites.fr");
    expect(url.pathname).toBe("/marketplace/v2/places");
    expect(url.searchParams.get("q")).toBe("Tour Eiffel");
    expect(url.searchParams.get("count")).toBe("5");
  });

  it("construit un itinéraire piéton en horaires de base", () => {
    const { buildPrimUrl } = loadPlayground();
    const url = buildPrimUrl("journeys", {
      fromLon: "2.3376",
      fromLat: "48.8606",
      toLon: "2.2359",
      toLat: "48.8918",
      datetime: "2027-01-05T08:30",
      count: "3",
      walk: true,
    });
    expect(url.pathname).toBe("/marketplace/v2/journeys");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      from: "2.3376;48.8606",
      to: "2.2359;48.8918",
      datetime: "20270105T083000",
      datetime_represents: "departure",
      data_freshness: "base_schedule",
      count: "3",
      direct_path: "only",
      first_section_mode: "walking",
      last_section_mode: "walking",
    });
  });

  it("refuse les coordonnées invalides et les opérations inconnues", () => {
    const { buildPrimUrl } = loadPlayground();
    expect(() =>
      buildPrimUrl("journeys", {
        fromLon: "181",
        fromLat: "48.8606",
        toLon: "2.2359",
        toLat: "48.8918",
        datetime: "2027-01-05T08:30",
        count: "3",
      }),
    ).toThrow(/fromLon/);
    expect(() => buildPrimUrl("unknown", {})).toThrow(/inconnue/);
  });

  it("envoie le token dans apikey sans l’exposer et masque sa réponse", async () => {
    const { requestPrim } = loadPlayground();
    const token = "token-prim-de-test";
    const fetchMock = vi.fn(
      async (input: string, init?: RequestInit): Promise<PrimResponse> => {
        expect(input).toContain("/marketplace/v2/places");
        expect(init?.method).toBe("GET");
        return {
          ok: false,
          status: 401,
          headers: new Headers({
            "content-type": "application/json",
            "cf-ray": "ray-test",
            "x-ratelimit-remaining": "999",
            "x-private-header": "ne-pas-afficher",
          }),
          text: async () => JSON.stringify({ echo: token }),
        };
      },
    );
    const result = await requestPrim({
      token,
      operation: "places",
      values: { q: "Tour Eiffel", count: "5" },
      fetchImpl: fetchMock,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).not.toContain(token);
    expect(init?.headers).toEqual({
      Accept: "application/json",
      apikey: token,
    });
    expect(result.status).toBe(401);
    expect(result.body).not.toContain(token);
    expect(result.body).toContain("[redacted]");
    expect(result.headers).toEqual({
      "content-type": "application/json",
      "cf-ray": "ray-test",
      "x-ratelimit-remaining": "999",
    });
  });

  it("reste un fichier autonome sans persistance ni ressource externe", () => {
    expect(html).toContain('type="password"');
    expect(html).toContain('autocomplete="off"');
    expect(html).toContain("connect-src https://prim.iledefrance-mobilites.fr");
    expect(html).not.toMatch(
      /localStorage|sessionStorage|indexedDB|document\.cookie/i,
    );
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/i);
  });
});
