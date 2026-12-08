import type { IncidentCategory } from './incidents';

/**
 * Types and helpers for "What's reported here?" (GET /api/v1/areas/summary).
 * Must match the backend's AreaSummary. Facts only: there is deliberately no safety score.
 */

export type TimeOfDay = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';

/** How much data there is. Says nothing about safety. */
export type DataLevel = 'NONE' | 'LIMITED' | 'SOME';

export type AreaSummary = {
  radiusMeters: number;
  windowDays: number;
  from: string;
  to: string;
  total: number;
  verified: number;
  previousTotal: number;
  includesDemo: boolean;
  byCategory: Record<IncidentCategory, number>;
  byTimeOfDay: Record<TimeOfDay, number>;
  dataLevel: DataLevel;
};

/** The only radii the server accepts. */
export const RADII = [250, 500, 1000] as const;
export type Radius = (typeof RADII)[number];
export const DEFAULT_RADIUS: Radius = 500;

export function radiusLabel(radius: number): string {
  return radius >= 1000 ? `${radius / 1000} km` : `${radius} m`;
}

export function areaSummaryPath(latitude: number, longitude: number, radius: Radius): string {
  return `/api/v1/areas/summary?lat=${latitude.toFixed(5)}&lon=${longitude.toFixed(5)}&radius=${radius}`;
}

export const TIME_OF_DAY: { key: TimeOfDay; label: string; hours: string }[] = [
  { key: 'MORNING', label: 'Morning', hours: '5 am – 12 pm' },
  { key: 'AFTERNOON', label: 'Afternoon', hours: '12 – 5 pm' },
  { key: 'EVENING', label: 'Evening', hours: '5 – 9 pm' },
  { key: 'NIGHT', label: 'Night', hours: '9 pm – 5 am' },
];

/** The headline, e.g. "3 reports". */
export function reportsLabel(count: number): string {
  return count === 1 ? '1 report' : `${count} reports`;
}

/** An honest sentence about how much the numbers can tell you. */
export function dataLevelText(summary: Pick<AreaSummary, 'dataLevel' | 'total' | 'windowDays'>): string {
  switch (summary.dataLevel) {
    case 'NONE':
      return `No reports here in the last ${summary.windowDays} days. That does not mean nothing happened: many incidents are never reported.`;
    case 'LIMITED':
      return `Only ${reportsLabel(summary.total)}: too few to show a pattern.`;
    case 'SOME':
      return `Based on ${reportsLabel(summary.total)} from the community.`;
  }
}

/** Plain comparison with the period before. No "safer" or "more dangerous", just numbers. */
export function trendText(summary: Pick<AreaSummary, 'total' | 'previousTotal' | 'windowDays'>): string {
  const before = `${summary.windowDays} days before that: ${reportsLabel(summary.previousTotal)}`;
  if (summary.total === summary.previousTotal) return `${before} (the same number).`;
  return `${before}.`;
}

/**
 * A circle of `radiusMeters` around a point, as a GeoJSON polygon the map can draw.
 * Uses the usual "flat earth" shortcut, which is accurate to well under 1% at these distances.
 */
export function circlePolygon([lon, lat]: [number, number], radiusMeters: number, steps = 64): GeoJSON.Feature<GeoJSON.Polygon> {
  const metresPerDegreeLat = 111_320;
  const metresPerDegreeLon = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([lon + (radiusMeters * Math.sin(angle)) / metresPerDegreeLon, lat + (radiusMeters * Math.cos(angle)) / metresPerDegreeLat]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}
