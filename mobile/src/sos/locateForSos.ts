import * as Location from 'expo-location';

export type SosLocation = { latitude: number; longitude: number; accuracyMeters: number | null };

/**
 * The phone's position for an SOS, or null. Never shows a permission prompt (that would get in the
 * way during an emergency) and never waits longer than `timeoutMs`: SOS starts without a location
 * rather than waiting for one.
 */
export async function locateForSos(timeoutMs = 4_000): Promise<SosLocation | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const fresh = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    const position = fresh ?? (await Location.getLastKnownPositionAsync().catch(() => null));
    if (!position) return null;
    return {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracyMeters: position.coords.accuracy ?? null,
    };
  } catch {
    return null;
  }
}
