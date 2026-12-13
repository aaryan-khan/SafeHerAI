/**
 * Safe Walk: types and small helpers.
 *
 * The phone only REMINDS. The real safety net runs on the server: if a walk is still active
 * 10 minutes after the expected arrival, the server starts an SOS (dry run in this version),
 * even if this phone is off.
 */

export type WalkStatus = 'ACTIVE' | 'ARRIVED' | 'CANCELLED' | 'ESCALATED';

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
};

export type StartWalk = {
  clientRequestId: string;
  durationMinutes: number;
  destinationLatitude?: number;
  destinationLongitude?: number;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
};

/** The walk lengths offered on the setup screen, in minutes. The server accepts 5 to 240. */
export const DURATION_CHOICES = [5, 10, 15, 20, 30, 45, 60] as const;
export const EXTEND_CHOICES = [10, 30] as const;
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
