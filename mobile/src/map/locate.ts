import * as Location from 'expo-location';

/** Indoors a GPS fix can take a long time; after this we fall back to the last known position. */
const LOCATE_TIMEOUT_MS = 15_000;

export type LocateResult =
  | { ok: true; longitude: number; latitude: number; accuracy: number | null }
  | { ok: false; message: string; blocked: boolean };

/**
 * Finds where the phone is now, asking for "while using the app" permission the first time.
 * Never asks for background location. Nothing is sent anywhere by this function.
 */
export async function locateOnce(): Promise<LocateResult> {
  try {
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (!permission.granted) {
      return {
        ok: false,
        blocked: !permission.canAskAgain,
        message: permission.canAskAgain
          ? 'Location was not allowed. You can still move the map by hand.'
          : 'Location permission is off for SafeHerAI. Turn it on in Settings, or move the map by hand.',
      };
    }
    const position =
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), LOCATE_TIMEOUT_MS)),
      ])) ?? (await Location.getLastKnownPositionAsync());
    if (!position) throw new Error('no position');
    return {
      ok: true,
      longitude: position.coords.longitude,
      latitude: position.coords.latitude,
      accuracy: position.coords.accuracy ?? null,
    };
  } catch {
    return {
      ok: false,
      blocked: false,
      message: "Couldn't find your location. Check that location is turned on, or move the map by hand.",
    };
  }
}
