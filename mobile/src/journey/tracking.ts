import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { ApiError } from '@/api/client';
import type { LatLon } from '@/api/routes';
import { sharedApi } from '@/api/sharedClient';
import { SEND_AT_MOST_EVERY_MS, shouldSendPosition } from '@/journey/progress';

/**
 * Safe Journey tracking with the screen off (Milestone 14, part 4).
 *
 * How it stays private and within Google Play's rules:
 * - It runs only during a Safe Journey, and Android shows a "Safe Journey is on" notification the whole time.
 * - It uses a foreground service started while the app is open. The app never asks for "Allow all the time"
 *   (the background location permission is blocked in app.json).
 * - Only the latest position is sent, at most every 15 seconds: every minute, or sooner after moving 100 m.
 *   The server keeps only the latest one, never a trail.
 * - It stops when the journey ends (arrived, ended, or an SOS started), and when the user logs out.
 */
export const JOURNEY_TASK = 'safeherai-journey-location';

/** Which journey the background task reports for. Kept on the phone so the task still knows after a restart. */
const JOURNEY_ID_KEY = 'safeherai.journeyId';

export const JOURNEY_NOTIFICATION = {
  notificationTitle: 'Safe Journey is on',
  notificationBody: 'SafeHerAI shares your latest position until you check in. Tap to check in, add time or end it.',
  notificationColor: '#7C5CFF',
  killServiceOnDestroy: false,
};

let lastSent: { at: number; position: LatLon } | null = null;

type TaskBody = { data?: unknown; error?: { message?: string } | null };

/** Runs whenever Android delivers new positions, with the app open or not. */
export async function handleJourneyLocations({ data, error }: TaskBody): Promise<void> {
  if (error) return;
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations ?? [];
  const latest = locations[locations.length - 1];
  if (!latest) return;

  const journeyId = await SecureStore.getItemAsync(JOURNEY_ID_KEY).catch(() => null);
  if (!journeyId) {
    await stopJourneyTracking(); // no journey any more: nothing to report for
    return;
  }

  const position = { latitude: latest.coords.latitude, longitude: latest.coords.longitude };
  const now = Date.now();
  if (!shouldSendPosition(lastSent, position, now)) return;
  lastSent = { at: now, position };

  try {
    const accuracy = latest.coords.accuracy;
    const walk = await sharedApi.walkLocation(journeyId, { ...position, ...(accuracy != null ? { accuracyMeters: accuracy } : {}) });
    if (walk.status !== 'ACTIVE') await stopJourneyTracking();
  } catch (e) {
    // 409: the journey already ended (for example the server started an SOS). 404: it's gone.
    // 401: the login ended. In all three, stop. Network problems: keep going and try with the next position;
    // the server's own check for a missed arrival doesn't depend on these updates.
    if (e instanceof ApiError && e.kind === 'http' && (e.status === 409 || e.status === 404 || e.status === 401)) {
      await stopJourneyTracking();
    }
  }
}

// Must be defined when the JavaScript starts, before any screen: Android may start the app in the
// background just to deliver a position. index.js imports this file first for that reason.
if (!TaskManager.isTaskDefined(JOURNEY_TASK)) {
  TaskManager.defineTask(JOURNEY_TASK, handleJourneyLocations);
}

export type TrackingResult = 'started' | 'noPermission' | 'failed';

/**
 * Starts tracking with the screen off for a journey. Must be called while the app is open (Android refuses
 * to start it from the background). Never shows a permission prompt: starting a journey already asked.
 */
export async function startJourneyTracking(journeyId: string): Promise<TrackingResult> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return 'noPermission';
    await SecureStore.setItemAsync(JOURNEY_ID_KEY, journeyId);
    if (await Location.hasStartedLocationUpdatesAsync(JOURNEY_TASK)) return 'started';
    lastSent = null;
    await Location.startLocationUpdatesAsync(JOURNEY_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: SEND_AT_MOST_EVERY_MS,
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      foregroundService: JOURNEY_NOTIFICATION,
    });
    return 'started';
  } catch {
    return 'failed';
  }
}

/** Stops tracking and forgets the journey. Safe to call when it isn't running. */
export async function stopJourneyTracking(): Promise<void> {
  lastSent = null;
  await SecureStore.deleteItemAsync(JOURNEY_ID_KEY).catch(() => {});
  try {
    if (await Location.hasStartedLocationUpdatesAsync(JOURNEY_TASK)) {
      await Location.stopLocationUpdatesAsync(JOURNEY_TASK);
    }
  } catch {
    // Not running, or the phone refused: nothing more to do.
  }
}

export async function isJourneyTracking(): Promise<boolean> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(JOURNEY_TASK);
  } catch {
    return false;
  }
}
