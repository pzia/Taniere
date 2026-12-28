import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { contexts, journeys } from "./mobility-benchmark-data.mjs";

const help = `Usage : node scripts/benchmark-mobility.mjs [--help]

Variables :
  MOTIS_BASE_URL          URL MOTIS (défaut http://127.0.0.1:8080)
  MOTIS_API_TOKEN         Jeton facultatif en local, requis sur un service protégé
  BENCHMARK_OUTPUT        Rapport JSON (défaut .cloudflare/benchmarks/…)
  BENCHMARK_LIMIT         Nombre de couples pour un essai rapide
  BENCHMARK_WALK=0        Désactive la marche directe MOTIS de comparaison
  BENCHMARK_GEOPF=1       Active aussi la marche Géoplateforme (appels publics)
  BENCHMARK_STRICT=1      Échec si une couverture locale est inférieure à 95 %

Le rapport mesure uniquement la couverture et la latence locales.`;

function percentile(values, ratio) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)];
}

async function fetchJson(url, { headers = {}, timeout = 30_000 } = {}) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function shortestScheduled(itineraries, direct = false) {
  return [...(itineraries ?? [])]
    .filter(
      (itinerary) =>
        itinerary.duration > 0 &&
        (direct ||
          (itinerary.legs?.some((leg) => leg.mode !== "WALK") &&
            itinerary.legs?.every((leg) => leg.realTime !== true))),
    )
    .sort(
      (left, right) =>
        left.duration - right.duration ||
        String(left.startTime).localeCompare(String(right.startTime)),
    )[0];
}

async function measure(callback) {
  const started = performance.now();
  try {
    const result = await callback();
    return {
      status: "ok",
      durationSeconds: result.duration,
      distanceMeters: result.distance ?? null,
      departureAt: result.startTime ?? null,
      arrivalAt: result.endTime ?? null,
      latencyMs: Math.round(performance.now() - started),
      error: null,
    };
  } catch (error) {
    return {
      status: "error",
      durationSeconds: null,
      distanceMeters: null,
      departureAt: null,
      arrivalAt: null,
      latencyMs: Math.round(performance.now() - started),
      error:
        error instanceof Error
          ? error.message.slice(0, 200)
          : "Erreur inconnue",
    };
  }
}

async function motisJourney(journey, mode, env) {
  const base = (env.MOTIS_BASE_URL ?? "http://127.0.0.1:8080").replace(
    /\/$/,
    "",
  );
  const url = new URL(`${base}/api/v6/plan`);
  const parameters = {
    fromPlace: `${journey.fromLat},${journey.fromLon}`,
    toPlace: `${journey.toLat},${journey.toLon}`,
    time: journey.context.iso,
    arriveBy: "false",
    timetableView: "false",
  };
  if (mode === "transit") {
    Object.assign(parameters, {
      transitModes: "TRANSIT",
      directModes: "",
      preTransitModes: "WALK",
      postTransitModes: "WALK",
      numItineraries: "3",
      maxItineraries: "5",
      searchWindow: "900",
    });
  } else {
    Object.assign(parameters, {
      transitModes: "",
      directModes: "WALK",
      maxDirectTime: "21600",
    });
  }
  for (const [key, value] of Object.entries(parameters)) {
    url.searchParams.set(key, value);
  }
  return measure(async () => {
    const payload = await fetchJson(url, {
      headers: env.MOTIS_API_TOKEN
        ? { Authorization: `Bearer ${env.MOTIS_API_TOKEN}` }
        : {},
      timeout: Number(env.BENCHMARK_TIMEOUT_MS ?? 30_000),
    });
    const itinerary = shortestScheduled(
      mode === "transit" ? payload.itineraries : payload.direct,
      mode === "walk",
    );
    if (!itinerary) throw new Error("no_route");
    return itinerary;
  });
}

async function geopfWalk(journey, env) {
  const base = (
    env.GEOPF_NAVIGATION_URL ?? "https://data.geopf.fr/navigation/itineraire"
  ).replace(/\/$/, "");
  const url = new URL(base);
  for (const [key, value] of Object.entries({
    resource: "bdtopo-osrm",
    start: `${journey.fromLon},${journey.fromLat}`,
    end: `${journey.toLon},${journey.toLat}`,
    profile: "pedestrian",
    optimization: "fastest",
    getSteps: "false",
    getBbox: "false",
    distanceUnit: "meter",
    timeUnit: "second",
    crs: "EPSG:4326",
    returnGeometry: "false",
  })) {
    url.searchParams.set(key, value);
  }
  return measure(async () => {
    const payload = await fetchJson(url, {
      timeout: Number(env.BENCHMARK_TIMEOUT_MS ?? 10_000),
    });
    if (!(payload.duration > 0)) throw new Error("no_route");
    return {
      duration: payload.duration,
      distance: payload.distance,
      startTime: journey.context.iso,
      endTime: new Date(
        Date.parse(journey.context.iso) + payload.duration * 1000,
      ).toISOString(),
    };
  });
}

function coverage(results, key) {
  const selected = results.map((result) => result[key]);
  const successful = selected.filter((result) => result?.status === "ok");
  return {
    total: selected.length,
    successful: successful.length,
    coverage: selected.length ? successful.length / selected.length : 0,
    medianLatencyMs: percentile(
      selected.map((result) => result?.latencyMs ?? 0),
      0.5,
    ),
    p95LatencyMs: percentile(
      selected.map((result) => result?.latencyMs ?? 0),
      0.95,
    ),
  };
}

export async function runBenchmark() {
  const env = process.env;
  const limit = Math.max(
    1,
    Math.min(journeys.length, Number(env.BENCHMARK_LIMIT ?? journeys.length)),
  );
  const selected = journeys.slice(0, limit);
  const results = [];
  for (const journey of selected) {
    const result = {
      id: journey.id,
      from: {
        name: journey.fromName,
        lat: journey.fromLat,
        lon: journey.fromLon,
      },
      to: { name: journey.toName, lat: journey.toLat, lon: journey.toLon },
      context: journey.context.id,
      requestedAt: journey.context.iso,
      motis: await motisJourney(journey, "transit", env),
      motisWalk:
        env.BENCHMARK_WALK === "0"
          ? null
          : await motisJourney(journey, "walk", env),
      geoplateforme:
        env.BENCHMARK_GEOPF === "1" ? await geopfWalk(journey, env) : null,
    };
    results.push(result);
    console.log(
      `${result.id} ${result.context} MOTIS=${result.motis.status}:${result.motis.durationSeconds ?? "-"}`,
    );
  }
  const motis = coverage(results, "motis");
  const motisWalk = coverage(
    results.filter((result) => result.motisWalk),
    "motisWalk",
  );
  const geoplateforme = coverage(
    results.filter((result) => result.geoplateforme),
    "geoplateforme",
  );
  const complete =
    motis.coverage >= 0.95 &&
    (motisWalk.total === 0 || motisWalk.coverage >= 0.95) &&
    (geoplateforme.total === 0 || geoplateforme.coverage >= 0.95);
  const summary = {
    complete,
    scope: "local_coverage_only",
    contexts: contexts.map((context) => context.id),
    motis,
    motisWalk,
    geoplateforme,
  };
  const output = path.resolve(
    env.BENCHMARK_OUTPUT ??
      `.cloudflare/benchmarks/mobility-${new Date().toISOString().replaceAll(":", "-")}.json`,
  );
  await mkdir(path.dirname(output), { recursive: true, mode: 0o700 });
  await writeFile(
    output,
    `${JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        summary,
        results,
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
  console.log(JSON.stringify({ ...summary, output }, null, 2));
  return summary;
}

const isMain =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(help);
  } else {
    try {
      const summary = await runBenchmark();
      if (process.env.BENCHMARK_STRICT === "1" && !summary.complete) {
        process.exitCode = 1;
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
