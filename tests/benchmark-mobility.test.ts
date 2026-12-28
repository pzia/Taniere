import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runBenchmark } from "../scripts/benchmark-mobility.mjs";
import { contexts, journeys } from "../scripts/mobility-benchmark-data.mjs";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("benchmark de mobilité local", () => {
  it("contient 40 couples représentatifs répartis sur quatre contextes", () => {
    expect(journeys).toHaveLength(40);
    expect(new Set(journeys.map((journey) => journey.id)).size).toBe(40);
    expect(contexts).toHaveLength(4);
    for (const context of contexts) {
      expect(
        journeys.filter((journey) => journey.context.id === context.id),
      ).toHaveLength(10);
    }
    for (const journey of journeys) {
      expect(journey.fromLat).toBeGreaterThanOrEqual(-90);
      expect(journey.fromLat).toBeLessThanOrEqual(90);
      expect(journey.fromLon).toBeGreaterThanOrEqual(-180);
      expect(journey.fromLon).toBeLessThanOrEqual(180);
    }
  });

  it("ignore les anciennes variables PRIM et écrit un rapport local protégé", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "taniere-benchmark-"));
    const output = path.join(directory, "report.json");
    try {
      vi.stubEnv("MOTIS_BASE_URL", "https://motis.test");
      vi.stubEnv("MOTIS_API_TOKEN", "jeton-local-de-test");
      vi.stubEnv("BENCHMARK_LIMIT", "2");
      vi.stubEnv("BENCHMARK_WALK", "0");
      vi.stubEnv("BENCHMARK_OUTPUT", output);
      vi.stubEnv("BENCHMARK_PRIM", "1");
      vi.stubEnv("PRIM_API_KEY", "ancienne-cle-a-ne-pas-utiliser");
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        const url = new URL(
          input instanceof Request
            ? input.url
            : input instanceof URL
              ? input.href
              : input,
        );
        expect(url.hostname).toBe("motis.test");
        return Response.json({
          direct: [],
          itineraries: [
            {
              duration: 600,
              startTime: "2027-01-05T07:30:00Z",
              endTime: "2027-01-05T07:40:00Z",
              legs: [{ mode: "BUS", realTime: false }],
            },
          ],
        });
      });
      vi.stubGlobal("fetch", fetchMock);
      vi.spyOn(console, "log").mockImplementation(() => undefined);

      const summary = await runBenchmark();
      expect(summary).toMatchObject({
        complete: true,
        scope: "local_coverage_only",
        motis: { total: 2, successful: 2, coverage: 1 },
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const raw = readFileSync(output, "utf8");
      expect(raw).not.toContain("ancienne-cle-a-ne-pas-utiliser");
      expect(raw).not.toContain("jeton-local-de-test");
      expect(raw).not.toContain("prim");
      expect(statSync(output).mode & 0o077).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
