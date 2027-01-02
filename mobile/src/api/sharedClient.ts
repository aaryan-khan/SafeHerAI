import { createApiClient } from '@/api/client';
import { secureTokenStore } from '@/auth/tokenStorage';
import { API_URL } from '@/config/env';

const expiredListeners = new Set<() => void>();

/**
 * The one API client for the whole app, used by the screens and by the Safe Journey background task.
 *
 * There must be only one: each refresh token works once. Two clients renewing the login at the same moment
 * would both use the same token, and the server treats that as a stolen token and ends the session.
 */
export const sharedApi = createApiClient({
  baseUrl: API_URL,
  tokenStore: secureTokenStore,
  onSessionExpired: () => expiredListeners.forEach((listener) => listener()),
});

/** Called when the login can't be renewed and the user must log in again. Returns a function to stop listening. */
export function onSessionExpired(listener: () => void): () => void {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}
