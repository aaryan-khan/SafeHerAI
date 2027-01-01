import type { LatLon } from '@/api/routes';
import { MAX_MINUTES, MIN_MINUTES, type JourneyRoute } from '@/api/walks';

/**
 * Safe Journey maths, kept free of React so it can be tested on its own.
 * All estimates come from the route's own time, which has NO live traffic.
 */

/** The server accepts at most this many route points (and limits the size of a request). */
export const MAX_SENT_ROUTE_POINTS = 1000;
/** Further than this from the chosen route, we don't estimate time left: the person may have taken another way. */
export const OFF_ROUTE_METERS = 300;
/** Buffer added to the route's estimate for the arrival deadline. The user can change the deadline. */
export const DEADLINE_BUFFER_MINUTES = 10;

/** Position updates (decision 4A): every 60 s, or after moving 100 m, but never more often than every 15 s. */
export const SEND_EVERY_MS = 60_000;
export const SEND_AFTER_METERS = 100;
export const SEND_AT_MOST_EVERY_MS = 15_000;

type Point = [number, number]; // [longitude, latitude]

/**
 * Keeps at most `max` points, always including the first and last, by taking evenly spaced points.
 * Route lines from openrouteservice are dense, so the shape stays close.
 */
export function simplifyLine(line: Point[], max = MAX_SENT_ROUTE_POINTS): Point[] {
  if (line.length <= max) return line.map((p) => [round6(p[0]), round6(p[1])]);
  const result: Point[] = [];
  const step = (line.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) {
    const p = line[Math.round(i * step)];
    result.push([round6(p[0]), round6(p[1])]);
  }
  return result;
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/** Flat (equirectangular) metres around a latitude: accurate enough over a few kilometres. */
function toXY([lon, lat]: Point, refLat: number): [number, number] {
  const k = 111_320;
  return [lon * k * Math.cos((refLat * Math.PI) / 180), lat * k];
}

export type RouteProgress = {
  /** Metres from the closest point on the route to the end, along the route. */
  remainingMeters: number;
  /** How far the position is from the route. */
  offRouteMeters: number;
};

/** Where a position is along a route: how much is left, and how far off the route it is. */
export function routeProgress(line: Point[], position: LatLon): RouteProgress | null {
  if (line.length < 2) return null;
  const ref = position.latitude;
  const here = toXY([position.longitude, position.latitude], ref);
  const pts = line.map((p) => toXY(p, ref));
  const segLength = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  // Distance from the end of each segment to the end of the route.
  const after: number[] = new Array(segLength.length).fill(0);
  for (let i = segLength.length - 2; i >= 0; i--) after[i] = after[i + 1] + segLength[i + 1];

  let best = { off: Infinity, remaining: 0 };
  for (let i = 0; i < segLength.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const len = segLength[i];
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((here[0] - ax) * (bx - ax) + (here[1] - ay) * (by - ay)) / (len * len)));
    const px = ax + t * (bx - ax);
    const py = ay + t * (by - ay);
    const off = Math.hypot(here[0] - px, here[1] - py);
    if (off < best.off) best = { off, remaining: (1 - t) * len + after[i] };
  }
  return { remainingMeters: best.remaining, offRouteMeters: best.off };
}

/**
 * Seconds left by the route's own pace (route time / route length), or null when there's no
 * sensible estimate: no route, no position, or too far from the route.
 */
export function estimateSecondsLeft(route: JourneyRoute | null | undefined, position: LatLon | null): number | null {
  if (!route || !position || route.distanceMeters <= 0) return null;
  const progress = routeProgress(route.line, position);
  if (!progress || progress.offRouteMeters > OFF_ROUTE_METERS) return null;
  return progress.remainingMeters * (route.durationSeconds / route.distanceMeters);
}

/** The deadline offered for a route: its time rounded up to 5 minutes, plus the buffer, within the server's limits. */
export function suggestedMinutes(durationSeconds: number): number {
  const rounded = Math.ceil(durationSeconds / 60 / 5) * 5;
  return clampMinutes(rounded + DEADLINE_BUFFER_MINUTES);
}

export function clampMinutes(minutes: number): number {
  return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, Math.round(minutes)));
}

/** Straight-line metres between two points (haversine). */
function metres(a: LatLon, b: LatLon): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(toRad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(toRad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Whether to send this position now (decision 4A). `last` is the last position sent and when. */
export function shouldSendPosition(last: { at: number; position: LatLon } | null, position: LatLon, now: number): boolean {
  if (!last) return true;
  const elapsed = now - last.at;
  if (elapsed < SEND_AT_MOST_EVERY_MS) return false;
  return elapsed >= SEND_EVERY_MS || metres(last.position, position) >= SEND_AFTER_METERS;
}
