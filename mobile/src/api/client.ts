import { areaSummaryPath, type AreaSummary, type Radius } from './areas';
import { incidentsPath, type IncidentPage, type MapArea, type NewReport, type OwnIncident } from './incidents';
import type { LatLon, RouteComparison } from './routes';
import type { PlaceSearchRequest, PlaceSearchResult } from './places';
import type { TextHints } from './textCheck';
import type { ModerationChange, ModerationItem } from './moderation';
import type { Contact, ContactInput, ContactList, SosEvent, StartSos } from './safety';
import type { StartWalk, TravelMode, Walk } from './walks';
/**
 * Talks to the SafeHerAI backend.
 *
 * Token rules:
 * - The access token (valid 15 min) is kept only in memory.
 * - The refresh token is kept in the phone's secure storage (see tokenStorage.ts).
 * - When the server says the access token is no longer valid (401), we refresh ONCE and retry.
 * - Only one refresh runs at a time. Two parallel refreshes would reuse the same refresh token,
 *   which the backend treats as theft and ends the whole session.
 */

export type Role = 'USER' | 'MODERATOR' | 'ADMIN';

export type User = {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  createdAt: string;
};

type AuthResponse = {
  tokenType: string;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  user: User;
};

export type ApiErrorKind = 'not-configured' | 'network' | 'timeout' | 'http';

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    readonly status?: number,
    readonly title?: string,
    readonly detail?: string,
    /** Field name -> problem, from the backend's validation errors. */
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(detail ?? title ?? kind);
  }
}

/** Where the refresh token lives. The real one uses secure storage; tests use memory. */
export interface TokenStore {
  getRefreshToken(): Promise<string | null>;
  setRefreshToken(token: string): Promise<void>;
  clear(): Promise<void>;
}

type Options = {
  baseUrl: string | null;
  tokenStore: TokenStore;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Called when the session can't be renewed and the user must log in again. */
  onSessionExpired?: () => void;
};

type RequestOptions = { method?: string; body?: unknown; accessToken?: string; timeoutMs?: number };

export function createApiClient({
  baseUrl,
  tokenStore,
  fetchImpl = fetch,
  timeoutMs = 10_000,
  onSessionExpired,
}: Options) {
  let accessToken: string | null = null;
  let refreshing: Promise<User> | null = null;

  /** One HTTP call. Turns every failure into an ApiError. */
  async function send<T>(
    path: string,
    { method = 'GET', body, accessToken: token, timeoutMs: requestTimeoutMs = timeoutMs }: RequestOptions = {},
  ): Promise<T> {
    if (!baseUrl) {
      throw new ApiError('not-configured');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(controller.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    const data = text ? safeJson(text) : undefined;
    if (!response.ok) {
      const fieldErrors: Record<string, string> = {};
      for (const e of (data?.errors ?? []) as { field?: string; message?: string }[]) {
        if (e.field && e.message) fieldErrors[e.field] = e.message;
      }
      throw new ApiError('http', response.status, data?.title, data?.detail, fieldErrors);
    }
    return data as T;
  }

  async function startSession(response: AuthResponse): Promise<User> {
    accessToken = response.accessToken;
    await tokenStore.setRefreshToken(response.refreshToken);
    return response.user;
  }

  async function endSessionLocally() {
    accessToken = null;
    await tokenStore.clear();
  }

  /** Gets a fresh token pair. Shared by everyone who needs it at the same moment. */
  function refreshSession(): Promise<User> {
    if (!refreshing) {
      refreshing = (async () => {
        const refreshToken = await tokenStore.getRefreshToken();
        if (!refreshToken) {
          throw new ApiError('http', 401, 'Unauthorized', 'Please log in.');
        }
        try {
          return await startSession(
            await send<AuthResponse>('/api/v1/auth/refresh', { method: 'POST', body: { refreshToken } }),
          );
        } catch (error) {
          // Only a definite "no" from the server ends the session. A network problem does not:
          // we keep the refresh token so the user stays logged in when the connection returns.
          if (error instanceof ApiError && error.kind === 'http' && error.status === 401) {
            await endSessionLocally();
            onSessionExpired?.();
          }
          throw error;
        }
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  /** A call that needs the user to be logged in. Refreshes and retries once on 401. */
  async function authed<T>(path: string, options: RequestOptions = {}): Promise<T> {
    if (!accessToken) {
      await refreshSession();
    }
    try {
      return await send<T>(path, { ...options, accessToken: accessToken ?? undefined });
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'http' && error.status === 401) {
        await refreshSession();
        return send<T>(path, { ...options, accessToken: accessToken ?? undefined });
      }
      throw error;
    }
  }

  return {
    async register(input: { email: string; password: string; displayName: string }): Promise<User> {
      return startSession(await send<AuthResponse>('/api/v1/auth/register', { method: 'POST', body: input }));
    },

    async login(input: { email: string; password: string }): Promise<User> {
      return startSession(await send<AuthResponse>('/api/v1/auth/login', { method: 'POST', body: input }));
    },

    /** On app start: returns the user if a saved session is still valid, or null if there is none. */
    async restoreSession(): Promise<User | null> {
      if (!(await tokenStore.getRefreshToken())) {
        return null;
      }
      return refreshSession();
    },

    me(): Promise<User> {
      return authed<User>('/api/v1/users/me');
    },

    updateDisplayName(displayName: string): Promise<User> {
      return authed<User>('/api/v1/users/me', { method: 'PATCH', body: { displayName } });
    },

    /** Incidents inside a rectangle of map, newest first (at most 300). */
    incidentsInArea(area: MapArea): Promise<IncidentPage> {
      return authed<IncidentPage>(incidentsPath(area));
    },
    areaSummary(latitude: number, longitude: number, radius: Radius): Promise<AreaSummary> {
      return authed<AreaSummary>(areaSummaryPath(latitude, longitude, radius));
    },

    /** Hints about report text while typing. Short timeout: hints are optional. Nothing is stored. */
    textCheck(text: string): Promise<TextHints> {
      return authed<TextHints>('/api/v1/text-check', { method: 'POST', body: { text }, timeoutMs: 4_000 });
    },
    /**
     * Up to 3 walking routes with the reports near each. The server asks an outside routing
     * service, which can be slow, so this call may take up to 30 seconds.
     */
    compareRoutes(start: LatLon, end: LatLon, mode?: TravelMode): Promise<RouteComparison> {
      return authed<RouteComparison>('/api/v1/routes/compare', {
        method: 'POST',
        body: mode ? { start, end, mode } : { start, end },
        timeoutMs: 30_000,
      });
    },

    /** Places in India matching the text, nearest to `near` first. Nothing is stored. */
    searchPlaces(request: PlaceSearchRequest): Promise<PlaceSearchResult> {
      return authed<PlaceSearchResult>('/api/v1/places/search', { method: 'POST', body: request, timeoutMs: 12_000 });
    },

    reportIncident(report: NewReport): Promise<OwnIncident> {
      return authed<OwnIncident>('/api/v1/incidents', { method: 'POST', body: report });
    },

    async myIncidents(): Promise<OwnIncident[]> {
      return (await authed<{ items: OwnIncident[] }>('/api/v1/incidents/mine')).items;
    },

    async deleteIncident(id: string): Promise<void> {
      await authed<void>(`/api/v1/incidents/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    // ---------- Moderators only (the server checks the role) ----------
    async moderationQueue(): Promise<ModerationItem[]> {
      return (await authed<{ items: ModerationItem[] }>('/api/v1/moderation/incidents')).items;
    },
    moderate(id: string, change: ModerationChange): Promise<OwnIncident> {
      return authed<OwnIncident>(`/api/v1/moderation/incidents/${encodeURIComponent(id)}`, { method: 'PATCH', body: change });
    },

    /**
     * Deletes the account for good (needs the password). On success the tokens on this phone are
     * forgotten too. A wrong password is a 400, so it never looks like an expired session.
     */
    async deleteAccount(password: string): Promise<void> {
      await authed<void>('/api/v1/users/me/delete', { method: 'POST', body: { password } });
      await endSessionLocally();
    },

    // ---------- Trusted contacts (only the owner can see them) ----------
    contacts(): Promise<ContactList> {
      return authed<ContactList>('/api/v1/contacts');
    },
    addContact(input: ContactInput): Promise<Contact> {
      return authed<Contact>('/api/v1/contacts', { method: 'POST', body: input });
    },
    updateContact(id: string, input: ContactInput): Promise<Contact> {
      return authed<Contact>(`/api/v1/contacts/${encodeURIComponent(id)}`, { method: 'PUT', body: input });
    },
    async deleteContact(id: string): Promise<void> {
      await authed<void>(`/api/v1/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    // ---------- SOS ----------
    /**
     * Starts SOS, or returns the one already active. Safe to retry with the same clientRequestId:
     * the server never creates a second SOS for it.
     */
    startSos(request: StartSos): Promise<SosEvent> {
      return authed<SosEvent>('/api/v1/sos', { method: 'POST', body: request, timeoutMs: 15_000 });
    },
    /** The active SOS, or null if there is none (the server answers 204). */
    async activeSos(): Promise<SosEvent | null> {
      return (await authed<SosEvent | undefined>('/api/v1/sos/active')) ?? null;
    },
    resolveSos(id: string): Promise<SosEvent> {
      return authed<SosEvent>(`/api/v1/sos/${encodeURIComponent(id)}/resolve`, { method: 'POST' });
    },
    async sosHistory(): Promise<SosEvent[]> {
      return (await authed<{ items: SosEvent[] }>('/api/v1/sos/history')).items;
    },

    // ---------- Safe Walk ----------
    /** Starts a walk, or returns the one already active. Safe to retry with the same clientRequestId. */
    startWalk(request: StartWalk): Promise<Walk> {
      return authed<Walk>('/api/v1/walks', { method: 'POST', body: request, timeoutMs: 15_000 });
    },
    /** The active walk, or null if there is none (the server answers 204). */
    async activeWalk(): Promise<Walk | null> {
      return (await authed<Walk | undefined>('/api/v1/walks/active')) ?? null;
    },
    walkLocation(id: string, location: { latitude: number; longitude: number; accuracyMeters?: number }): Promise<Walk> {
      return authed<Walk>(`/api/v1/walks/${encodeURIComponent(id)}/location`, { method: 'POST', body: location });
    },
    extendWalk(id: string, minutes: number): Promise<Walk> {
      return authed<Walk>(`/api/v1/walks/${encodeURIComponent(id)}/extend`, { method: 'POST', body: { minutes } });
    },
    arriveWalk(id: string): Promise<Walk> {
      return authed<Walk>(`/api/v1/walks/${encodeURIComponent(id)}/arrive`, { method: 'POST' });
    },
    cancelWalk(id: string): Promise<Walk> {
      return authed<Walk>(`/api/v1/walks/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
    },
    
    /**
     * Ends the session. Always forgets the tokens on this phone.
     * Returns false if the server could not be told (it then expires on its own within 14 days).
     */
    async logout(): Promise<boolean> {
      const refreshToken = await tokenStore.getRefreshToken();
      let serverConfirmed = true;
      try {
        if (refreshToken) {
          await send('/api/v1/auth/logout', { method: 'POST', body: { refreshToken } });
        }
      } catch {
        serverConfirmed = false;
      } finally {
        await endSessionLocally();
      }
      return serverConfirmed;
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

function safeJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A friendly, honest message for any API failure. */
export function describeApiError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return 'Something went wrong. Please try again.';
  }
  switch (error.kind) {
    case 'not-configured':
      return 'The app has no usable server address. Set EXPO_PUBLIC_API_URL in mobile/.env (release builds need https://) and restart Expo.';
    case 'network':
      return "Can't reach the SafeHerAI server. Check your internet connection and try again.";
    case 'timeout':
      return 'The server took too long to answer. Please try again.';
    case 'http':
      if (error.status === 429) return 'Too many attempts. Please wait a minute and try again.';
      if (error.status !== undefined && error.status >= 500) {
        return 'Something went wrong on the server. Please try again later.';
      }
      return error.detail ?? 'The request could not be completed.';
  }
}
