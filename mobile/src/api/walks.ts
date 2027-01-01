import type { IconName } from '@/ui';

/**
 * Safe Journey (called Safe Walk before Milestone 14): types and small helpers.
 *
 * The phone only REMINDS. The real safety net runs on the server: if a journey is still active
 * 10 minutes after the expected arrival, the server starts an SOS (dry run in this version),
 * even if this phone is off.
 */

export type WalkStatus = 'ACTIVE' | 'ARRIVED' | 'CANCELLED' | 'ESCALATED';

/** How someone travels. TRANSIT = bus, metro or train: a timer only, because there are no routes for it. */
export type TravelMode = 'WALK' | 'CAR' | 'CYCLE' | 'TRANSIT';

export const TRAVEL_MODES: TravelMode[] = ['WALK', 'CAR', 'CYCLE', 'TRANSIT'];

export const MODE_INFO: Record<TravelMode, { label: string; icon: IconName; hasRoutes: boolean; travelling: string }> = {
  WALK: { label: 'Walk', icon: 'directions_walk', hasRoutes: true, travelling: 'Walking' },
  CAR: { label: 'Cab / auto / car', icon: 'local_taxi', hasRoutes: true, travelling: 'By cab, auto or car' },
  CYCLE: { label: 'Cycle', icon: 'directions_bike', hasRoutes: true, travelling: 'Cycling' },
  TRANSIT: { label: 'Bus / metro / train', icon: 'directions_bus', hasRoutes: false, travelling: 'By bus, metro or train' },
};

/** The route chosen when starting. line is [longitude, latitude] pairs; the time has no live traffic. */
export type JourneyRoute = { line: [number, number][]; distanceMeters: number; durationSeconds: number };

export type Walk = {
  id: string;
  status: WalkStatus;
  startedAt: string;
  expectedArrivalAt: string;
  /** If the walk is still active at this time, the server starts an SOS. */
  graceEndsAt: string;
  endedAt: string | null;
  destinationLatitude: number | null;
  destinationLongitude: number | null;
  lastLocationAt: string | null;
  /** The SOS the server started because the walk was overdue. */
  sosEventId: string | null;
  /** True while alerts are dry run: an SOS started for this walk sends nothing. */
  testMode: boolean;
  /** Older servers don't send these three. */
  mode?: TravelMode;
  route?: JourneyRoute | null;
  vehicleNumber?: string | null;
};

export type StartWalk = {
  clientRequestId: string;
  durationMinutes: number;
  destinationLatitude?: number;
  destinationLongitude?: number;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  mode?: TravelMode;
  route?: JourneyRoute;
  vehicleNumber?: string;
};

/** The longest vehicle number the server accepts, and the characters it allows. */
export const VEHICLE_NUMBER_MAX = 20;
export const VEHICLE_NUMBER_PATTERN = /^[A-Za-z0-9 -]*$/;

/** The walk lengths offered on the setup screen, in minutes. The server accepts 5 to 240. */
export const DURATION_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120] as const;
/** "Need more time" (decision 1A): adds these minutes. The server accepts 5 to 60. */
export const EXTEND_CHOICES = [5, 10, 15, 30] as const;
/** The journey length the server accepts, in minutes. */
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 240;
/** While the walk screen is open, the phone's position is sent this often. */
export const LOCATION_EVERY_MS = 60_000;
/** While the walk screen is open, the walk is re-read this often (to notice an escalation). */
export const REFRESH_EVERY_MS = 30_000;

/**
 * Where an active walk is, at a given moment:
 * onTime  - before the expected arrival
 * overdue - past the expected arrival, inside the grace period: check in now
 * late    - grace period over: the server is starting (or has started) an SOS
 */
export type WalkTiming = 'onTime' | 'overdue' | 'late';

export function walkTiming(walk: Pick<Walk, 'expectedArrivalAt' | 'graceEndsAt'>, now: number): WalkTiming {
  if (now < Date.parse(walk.expectedArrivalAt)) return 'onTime';
  if (now < Date.parse(walk.graceEndsAt)) return 'overdue';
  return 'late';
}

/** "12:05" or "1:02:05" for a number of milliseconds (never negative). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** "6:45 pm" in the phone's own format. */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
