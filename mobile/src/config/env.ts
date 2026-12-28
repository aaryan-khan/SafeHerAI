/**
 * App configuration read from mobile/.env at build time.
 *
 * IMPORTANT: every EXPO_PUBLIC_ value is copied into the app bundle, so anyone with the
 * app can read it. Only put public information here (like the server address),
 * never passwords, API keys or the backend's JWT_SECRET.
 */

/**
 * Removes a trailing slash so we can safely write `${API_URL}/path`.
 * With allowPlainHttp = false, an http:// address is refused (null): passwords and locations
 * must never travel unencrypted outside development on your own Wi-Fi.
 */
export function normaliseApiUrl(raw: string | undefined, allowPlainHttp = true): string | null {
  const value = raw?.trim();
  if (!value || !/^https?:\/\/[^\s/]+/.test(value)) {
    return null;
  }
  if (!allowPlainHttp && !/^https:\/\//i.test(value)) {
    return null;
  }
  return value.replace(/\/+$/, '');
}

/**
 * The backend address, e.g. http://192.168.1.20:8080, or null if not configured.
 * Development builds (__DEV__) may use http:// on your own Wi-Fi; release builds need https://.
 */
export const API_URL = normaliseApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__);
