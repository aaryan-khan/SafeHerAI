import { ApiError, describeApiError } from './client';
import type { IncidentCategory } from './incidents';
import type { DataLevel } from './areas';
import { CATEGORY, CATEGORY_ORDER } from '@/map/categories';
import type { TravelMode } from './walks';

/**
 * Types and helpers for comparing walking routes (POST /api/v1/routes/compare).
 * Must match the backend's RouteComparison. Facts only: no route is "recommended" or "safe".
 */

export type LatLon = { latitude: number; longitude: number };

export type RouteReports = {
  total: number;
  verified: number;
  includesDemo: boolean;
  byCategory: Record<IncidentCategory, number>;
  dataLevel: DataLevel;
};

export type RouteOption = {
  /** 1, 2, 3: shortest first. */
  number: number;
  distanceMeters: number;
  durationSeconds: number;
  /** [longitude, latitude] pairs. */
  line: [number, number][];
  reports: RouteReports;
};

export type RouteComparison = {
  /** Older servers don't send it (walking only then). */
  mode?: TravelMode;
  routes: RouteOption[];
  corridorMeters: number;
  windowDays: number;
  from: string;
  to: string;
  includesDemo: boolean;
  attribution: string;
};

/** Same limits as the server, checked first so the user gets an answer without waiting. */
export const MIN_ROUTE_METERS = 50;
export const MAX_ROUTE_METERS = 10_000;
/** Longest straight-line trip for each way of travelling, as on the server. */
export const MAX_ROUTE_METERS_BY_MODE: Record<Exclude<TravelMode, 'TRANSIT'>, number> = { WALK: 10_000, CYCLE: 30_000, CAR: 80_000 };
const MODE_WORD: Record<Exclude<TravelMode, 'TRANSIT'>, string> = { WALK: 'walking', CYCLE: 'cycling', CAR: 'driving' };

/**
 * One colour per route, so they can be told apart on the map.
 * Deliberately NOT green / amber / red, which people would read as "safe" / "unsafe".
 */
export const ROUTE_COLORS = ['#A78BFA', '#60A5FA', '#FF7AB6'] as const;

export function routeColor(number: number): string {
  return ROUTE_COLORS[(number - 1) % ROUTE_COLORS.length];
}

/** Straight-line distance in metres (haversine). */
export function metresBetween(a: LatLon, b: LatLon): number {
  const r = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** null if the two points are fine to compare, otherwise a message for the user. */
export function checkPoints(start: LatLon, end: LatLon, mode: Exclude<TravelMode, 'TRANSIT'> = 'WALK'): string | null {
  const metres = metresBetween(start, end);
  if (metres < MIN_ROUTE_METERS) {
    return 'The start and destination are too close together. Move the map to pick a destination further away.';
  }
  const max = MAX_ROUTE_METERS_BY_MODE[mode];
  if (metres > max) {
    return `Pick a destination within ${max / 1000} km to compare ${MODE_WORD[mode]} routes.`;
  }
  return null;
}

/** "850 m" or "1.6 km". */
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/** "19 min" or "1 h 5 min". Always at least 1 min. */
export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** "No reports", "1 report (1 verified)", "4 reports (0 verified)". */
export function routeReportsText(reports: Pick<RouteReports, 'total' | 'verified'>): string {
  if (reports.total === 0) return 'No reports';
  const count = reports.total === 1 ? '1 report' : `${reports.total} reports`;
  return `${count} (${reports.verified} verified)`;
}

/** The categories that were reported, most first, e.g. [{ label: 'Harassment', count: 2 }]. */
export function reportedCategories(byCategory: Record<IncidentCategory, number>) {
  return CATEGORY_ORDER.filter((key) => (byCategory[key] ?? 0) > 0)
    .map((key) => ({ key, label: CATEGORY[key].label, count: byCategory[key] }))
    .sort((a, b) => b.count - a.count);
}

/** The routes as map lines. The selected one is drawn on top and thicker. */
export function routeFeatures(routes: RouteOption[], selected: number | null): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const ordered = [...routes].sort((a, b) => Number(a.number === selected) - Number(b.number === selected));
  return {
    type: 'FeatureCollection',
    features: ordered.map((route) => ({
      type: 'Feature',
      id: route.number,
      properties: { number: route.number, color: routeColor(route.number), selected: route.number === selected },
      geometry: { type: 'LineString', coordinates: route.line },
    })),
  };
}

/** [west, south, east, north] around every route, for zooming the map to show them all. */
export function boundsOf(routes: RouteOption[]): [number, number, number, number] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const route of routes) {
    for (const [lon, lat] of route.line) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

/**
 * A clear message for a failed comparison. The server's own explanation is used for route
 * problems ("busy", "no walking route", "too many requests"), which the generic text would hide.
 */
export function routeErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.kind === 'http' && error.detail) {
    if (error.status === 422 || error.status === 429 || error.status === 503 || error.status === 400) {
      return error.detail;
    }
  }
  return describeApiError(error);
}
