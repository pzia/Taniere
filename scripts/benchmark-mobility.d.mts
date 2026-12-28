export interface BenchmarkCoverage {
  total: number;
  successful: number;
  coverage: number;
  medianLatencyMs: number | null;
  p95LatencyMs: number | null;
}

export interface BenchmarkSummary {
  complete: boolean;
  scope: "local_coverage_only";
  contexts: string[];
  motis: BenchmarkCoverage;
  motisWalk: BenchmarkCoverage;
  geoplateforme: BenchmarkCoverage;
}

export function runBenchmark(): Promise<BenchmarkSummary>;
