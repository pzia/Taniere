export interface BenchmarkContext {
  id: string;
  local: string;
  iso: string;
}

export interface BenchmarkJourney {
  id: string;
  fromName: string;
  fromLat: number;
  fromLon: number;
  toName: string;
  toLat: number;
  toLon: number;
  context: BenchmarkContext;
}

export const contexts: BenchmarkContext[];
export const journeys: BenchmarkJourney[];
