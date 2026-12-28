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

type BuildUrl = (operation: string, values: Record<string, string>) => URL;

type RequestPrim = (input: {
  token: string;
  operation: string;
  values: Record<string, string>;
  fetchImpl: (input: string, init?: RequestInit) => Promise<PrimResponse>;
  timeoutMs?: number;
}) => Promise<PrimResult>;

type NextWeekdayAtEight = (now?: Date) => string;

function loadPlayground() {
  if (!script) throw new Error("Script autonome introuvable");
  const context = vm.createContext({
    URL,
    URLSearchParams,
    AbortController,
    Headers,
    Intl,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(script, context);
  return {
    buildPrimUrl: vm.runInContext("buildPrimUrl", context) as BuildUrl,
    requestPrim: vm.runInContext("requestPrim", context) as RequestPrim,
    nextWeekdayAtEight: vm.runInContext(
      "nextWeekdayAtEight",
      context,
    ) as NextWeekdayAtEight,
  };
}

describe("prototype PRIM autonome", () => {
  it("construit une recherche de lieux sur le domaine PRIM fixe", () => {
    const { buildPrimUrl } = loadPlayground();
    const url = buildPrimUrl("places", { q: "Tour Eiffel", count: "5" });
    expect(url.origin).toBe("https://prim.iledefrance-mobilites.fr");
    expect(url.pathname).toBe("/marketplace/v2/navitia/places");
    expect(url.searchParams.get("q")).toBe("Tour Eiffel");
    expect(url.searchParams.get("count")).toBe("5");
  });

  it("reproduit les paramètres de trajet du script Python", () => {
    const { buildPrimUrl } = loadPlayground();
    const url = buildPrimUrl("journeys", {
      fromLon: "2.2680",
      fromLat: "48.8840",
      toLon: "2.3120",
      toLat: "48.8750",
      datetime: "2027-01-05T08:00",
    });
    expect(url.pathname).toBe("/marketplace/v2/navitia/journeys");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: "2.268;48.884",
      to: "2.312;48.875",
      datetime: "20270105T080000",
      datetime_represents: "departure",
      data_freshness: "base_schedule",
      count: "3",
      "first_section_mode[]": "walking",
      "last_section_mode[]": "walking",
    });
    expect(url.searchParams.has("direct_path")).toBe(false);
  });

  it("calcule le prochain jour ouvré à 08:00 à Paris", () => {
    const { nextWeekdayAtEight } = loadPlayground();
    expect(nextWeekdayAtEight(new Date("2027-01-04T06:00:00Z"))).toBe(
      "2027-01-04T08:00",
    );
    expect(nextWeekdayAtEight(new Date("2027-01-08T07:00:00Z"))).toBe(
      "2027-01-11T08:00",
    );
    expect(nextWeekdayAtEight(new Date("2027-01-09T10:00:00Z"))).toBe(
      "2027-01-11T08:00",
    );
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
        expect(input).toContain("/marketplace/v2/navitia/places");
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

  it("conserve les valeurs de référence et la limite User-Agent visibles", () => {
    expect(html).toContain('id="from-lon" value="2.2680"');
    expect(html).toContain('id="from-lat" value="48.8840"');
    expect(html).toContain('id="to-lon" value="2.3120"');
    expect(html).toContain('id="to-lat" value="48.8750"');
    expect(html).toContain('id="datetime" type="datetime-local" readonly');
    expect(html).toContain("choix-college-prim-test/2.4.2");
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
