import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, type User } from '@/api/client';
import type { AreaSummary, Radius } from '@/api/areas';
import type { IncidentPage, MapArea, NewReport, OwnIncident } from '@/api/incidents';
import type { LatLon, RouteComparison } from '@/api/routes';
import type { PlaceSearchRequest, PlaceSearchResult } from '@/api/places';
import type { TextHints } from '@/api/textCheck';
import type { ModerationChange, ModerationItem } from '@/api/moderation';
import type { Contact, ContactInput, ContactList, SosEvent, StartSos } from '@/api/safety';
import type { StartWalk, TravelMode, Walk } from '@/api/walks';
import { onSessionExpired, sharedApi } from '@/api/sharedClient';
import { stopJourneyTracking } from '@/journey/tracking';

/**
 * loading   - checking for a saved session when the app starts
 * signedOut - no session; `notice` explains why if it ended unexpectedly
 * signedIn  - logged in
 * offline   - a saved session exists but the server can't be reached right now
 */
export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut'; notice?: string }
  | { status: 'signedIn'; user: User }
  | { status: 'offline' };

type AuthContextValue = {
  state: AuthState;
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string, displayName: string): Promise<void>;
  logout(): Promise<void>;
  reloadProfile(): Promise<void>;
  updateDisplayName(displayName: string): Promise<void>;
  retry(): Promise<void>;
  /** Logged-in API calls live here because they share the session's tokens. */
  incidentsInArea(area: MapArea): Promise<IncidentPage>;
  areaSummary(latitude: number, longitude: number, radius: Radius): Promise<AreaSummary>;
  compareRoutes(start: LatLon, end: LatLon, mode?: TravelMode): Promise<RouteComparison>;
  textCheck(text: string): Promise<TextHints>;
  searchPlaces(request: PlaceSearchRequest): Promise<PlaceSearchResult>;
  reportIncident(report: NewReport): Promise<OwnIncident>;
  myIncidents(): Promise<OwnIncident[]>;
  deleteIncident(id: string): Promise<void>;
  deleteAccount(password: string): Promise<void>;
  moderationQueue(): Promise<ModerationItem[]>;
  moderate(id: string, change: ModerationChange): Promise<OwnIncident>;
  contacts(): Promise<ContactList>;
  addContact(input: ContactInput): Promise<Contact>;
  updateContact(id: string, input: ContactInput): Promise<Contact>;
  deleteContact(id: string): Promise<void>;
  startSos(request: StartSos): Promise<SosEvent>;
  activeSos(): Promise<SosEvent | null>;
  resolveSos(id: string): Promise<SosEvent>;
  sosHistory(): Promise<SosEvent[]>;
  startWalk(request: StartWalk): Promise<Walk>;
  activeWalk(): Promise<Walk | null>;
  walkLocation(id: string, location: { latitude: number; longitude: number; accuracyMeters?: number }): Promise<Walk>;
  extendWalk(id: string, minutes: number): Promise<Walk>;
  arriveWalk(id: string): Promise<Walk>;
  cancelWalk(id: string): Promise<Walk>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  // One client for the whole app, shared with the Safe Journey background task (see sharedClient.ts).
  const api = sharedApi;

  useEffect(
    () =>
      onSessionExpired(() => {
        stopJourneyTracking();
        setState({ status: 'signedOut', notice: 'Your session has ended. Please log in again.' });
      }),
    [],
  );

  const restore = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const user = await api.restoreSession();
      setState(user ? { status: 'signedIn', user } : { status: 'signedOut' });
    } catch (error) {
      const offline = error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout');
      // On a 401, onSessionExpired has already set the signedOut notice.
      setState((current) => (offline ? { status: 'offline' } : current.status === 'loading' ? { status: 'signedOut' } : current));
    }
  }, [api]);

  useEffect(() => {
    restore();
  }, [restore]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      async login(email, password) {
        const user = await api.login({ email: email.trim(), password });
        setState({ status: 'signedIn', user });
      },
      async register(email, password, displayName) {
        const user = await api.register({ email: email.trim(), password, displayName: displayName.trim() });
        setState({ status: 'signedIn', user });
      },
      async logout() {
        await stopJourneyTracking(); // nothing may be sent after logging out
        const serverConfirmed = await api.logout();
        setState({
          status: 'signedOut',
          notice: serverConfirmed
            ? 'You have been logged out.'
            : "Logged out on this phone. The server couldn't be reached, so that session will expire on its own.",
        });
      },
      async reloadProfile() {
        const user = await api.me();
        setState({ status: 'signedIn', user });
      },
      async updateDisplayName(displayName) {
        const user = await api.updateDisplayName(displayName.trim());
        setState({ status: 'signedIn', user });
      },
      retry: restore,
      incidentsInArea: (area) => api.incidentsInArea(area),
      areaSummary: (latitude, longitude, radius) => api.areaSummary(latitude, longitude, radius),
      compareRoutes: (start, end, mode) => api.compareRoutes(start, end, mode),
      textCheck: (text) => api.textCheck(text),
      searchPlaces: (request) => api.searchPlaces(request),
      reportIncident: (report) => api.reportIncident(report),
      myIncidents: () => api.myIncidents(),
      deleteIncident: (id) => api.deleteIncident(id),
      async deleteAccount(password) {
        await api.deleteAccount(password);
        await stopJourneyTracking();
        setState({ status: 'signedOut', notice: 'Your account was deleted. Your reports stay on the map without your name.' });
      },
      moderationQueue: () => api.moderationQueue(),
      moderate: (id, change) => api.moderate(id, change),
      contacts: () => api.contacts(),
      addContact: (input) => api.addContact(input),
      updateContact: (id, input) => api.updateContact(id, input),
      deleteContact: (id) => api.deleteContact(id),
      startSos: (request) => api.startSos(request),
      activeSos: () => api.activeSos(),
      resolveSos: (id) => api.resolveSos(id),
      sosHistory: () => api.sosHistory(),
      startWalk: (request) => api.startWalk(request),
      activeWalk: () => api.activeWalk(),
      walkLocation: (id, location) => api.walkLocation(id, location),
      extendWalk: (id, minutes) => api.extendWalk(id, minutes),
      arriveWalk: (id) => api.arriveWalk(id),
      cancelWalk: (id) => api.cancelWalk(id),
    }),
    [api, restore, state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}
