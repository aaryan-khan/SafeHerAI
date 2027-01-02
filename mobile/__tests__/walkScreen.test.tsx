import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Alert, AppState } from 'react-native';
import { ApiError } from '@/api/client';
import type { RouteComparison } from '@/api/routes';
import type { Walk } from '@/api/walks';
import { useAuth } from '@/auth/AuthContext';
import WalkScreen from '@/app/walk';
import { isJourneyTracking, startJourneyTracking, stopJourneyTracking } from '@/journey/tracking';
import { locateOnce } from '@/map/locate';
import { locateForSos } from '@/sos/locateForSos';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/map/locate', () => ({ locateOnce: jest.fn() }));
jest.mock('@/sos/locateForSos', () => ({ locateForSos: jest.fn() }));
jest.mock('@/journey/tracking', () => ({
  isJourneyTracking: jest.fn(),
  startJourneyTracking: jest.fn(),
  stopJourneyTracking: jest.fn(),
}));
/** The real map is native code; this stand-in records what the screen draws on it. */
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const fake: Record<string, any> = { sources: {} };
  return {
    fake,
    Map: (props: any) => React.createElement(View, { testID: 'map' }, props.children),
    Camera: React.forwardRef((_props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({ fitBounds: jest.fn(), flyTo: jest.fn() }));
      return null;
    }),
    GeoJSONSource: (props: any) => {
      fake.sources[props.id] = props;
      return React.createElement(View, null, props.children);
    },
    Layer: () => null,
    NativeUserLocation: () => React.createElement(View, { testID: 'user-location' }),
  };
});

const { fake } = jest.requireMock('@maplibre/maplibre-react-native') as { fake: Record<string, any> };
const N = Notifications as jest.Mocked<typeof Notifications>;
const NOW = Date.parse('2026-12-10T12:00:00Z');

// A straight north-south route of about 2 km (0.018 degrees of latitude), 20 minutes by its own estimate.
const LINE: [number, number][] = [
  [72.84, 19.0],
  [72.84, 19.009],
  [72.84, 19.018],
];

function walk(overrides: Partial<Walk> = {}): Walk {
  return {
    id: 'w1',
    status: 'ACTIVE',
    startedAt: new Date(NOW).toISOString(),
    expectedArrivalAt: new Date(NOW + 20 * 60_000).toISOString(),
    graceEndsAt: new Date(NOW + 30 * 60_000).toISOString(),
    endedAt: null,
    destinationLatitude: null,
    destinationLongitude: null,
    lastLocationAt: null,
    sosEventId: null,
    testMode: true,
    mode: 'WALK',
    route: null,
    vehicleNumber: null,
    ...overrides,
  };
}

const POWAI = { name: 'Powai', detail: 'Mumbai, Maharashtra', latitude: 19.1176, longitude: 72.906, kind: 'suburb' };
const ANDHERI = { name: 'Andheri Station (W)', detail: 'Mumbai, Maharashtra', latitude: 19.1197, longitude: 72.8461, kind: 'bus_stop' };

function comparison(overrides: Partial<RouteComparison> = {}): RouteComparison {
  const reports = { total: 0, verified: 0, includesDemo: false, byCategory: { HARASSMENT: 0, STALKING: 0, POOR_LIGHTING: 0, UNSAFE_CROWD: 0, OTHER: 0 }, dataLevel: 'NONE' as const };
  return {
    mode: 'CAR',
    routes: [
      { number: 1, distanceMeters: 8900, durationSeconds: 14 * 60, line: LINE, reports },
      { number: 2, distanceMeters: 9600, durationSeconds: 25 * 60, line: LINE, reports: { ...reports, total: 2, verified: 1 } },
    ],
    corridorMeters: 50,
    windowDays: 90,
    from: '2026-09-10T00:00:00Z',
    to: '2026-12-10T00:00:00Z',
    includesDemo: false,
    attribution: 'Routes © openrouteservice.org by HeiGIT',
    ...overrides,
  };
}

function withServer(overrides: Record<string, unknown> = {}) {
  const auth = {
    activeWalk: jest.fn().mockResolvedValue(null),
    startWalk: jest.fn().mockResolvedValue(walk()),
    walkLocation: jest.fn().mockResolvedValue(walk()),
    extendWalk: jest.fn().mockResolvedValue(walk({ expectedArrivalAt: new Date(NOW + 30 * 60_000).toISOString() })),
    arriveWalk: jest.fn().mockResolvedValue(walk({ status: 'ARRIVED' })),
    cancelWalk: jest.fn().mockResolvedValue(walk({ status: 'CANCELLED' })),
    contacts: jest.fn().mockResolvedValue({ items: [{ id: 'c1' }], max: 5 }),
    compareRoutes: jest.fn().mockResolvedValue(comparison()),
    searchPlaces: jest.fn().mockResolvedValue({ places: [POWAI, ANDHERI], attribution: 'Search by HeiGIT (Photon)' }),
    ...overrides,
  };
  (useAuth as jest.Mock).mockReturnValue(auth);
  return auth;
}

/** Types in a place search box and taps the result. The search waits for typing to pause. */
async function searchAndPick(placeholder: string, text: string, result: RegExp) {
  await fireEvent.changeText(screen.getByPlaceholderText(placeholder), text);
  await act(async () => {
    jest.advanceTimersByTime(800);
  });
  await fireEvent.press(await screen.findByRole('button', { name: result }));
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  fake.sources = {};
  (locateOnce as jest.Mock).mockResolvedValue({ ok: true, latitude: 19.018, longitude: 72.843, accuracy: 12 });
  (locateForSos as jest.Mock).mockResolvedValue({ latitude: 19.02, longitude: 72.84, accuracyMeters: 9 });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  (isJourneyTracking as jest.Mock).mockResolvedValue(false);
  (startJourneyTracking as jest.Mock).mockResolvedValue('noPermission');
  (stopJourneyTracking as jest.Mock).mockResolvedValue(undefined);
});

/** Screen-off tracking starts fine and then runs. */
function trackingWorks() {
  let running = false;
  (isJourneyTracking as jest.Mock).mockImplementation(async () => running);
  (startJourneyTracking as jest.Mock).mockImplementation(async () => {
    running = true;
    return 'started';
  });
}
afterEach(() => jest.useRealTimers());

describe('Safe Journey: planning', () => {
  it('starts a walking journey of the chosen length with the current location, and schedules reminders', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: '30 minutes' }));
    await fireEvent.press(screen.getByRole('button', { name: /Start Safe Journey/ }));

    expect(auth.startWalk).toHaveBeenCalledWith(
      expect.objectContaining({ durationMinutes: 30, mode: 'WALK', latitude: 19.018, longitude: 72.843, accuracyMeters: 12 }),
    );
    const sent = auth.startWalk.mock.calls[0][0];
    expect(sent.clientRequestId).toEqual(expect.any(String));
    expect(sent.route).toBeUndefined();
    expect(sent.vehicleNumber).toBeUndefined();
    expect(N.scheduleNotificationAsync).toHaveBeenCalled();
    expect(await screen.findByText('Time left')).toBeOnTheScreen();
    expect(screen.getByText('20:00')).toBeOnTheScreen();
  });

  it('says honestly that it is in test mode, and that only the latest position is kept', async () => {
    withServer();
    await render(<WalkScreen />);
    expect(await screen.findByText(/If an SOS starts, nobody receives a message/)).toBeOnTheScreen();
    expect(screen.getByText(/also with the screen off, while a "Safe Journey is on" notification shows\. It stops when the journey ends\. Only the latest one is kept,\s+never a trail/)).toBeOnTheScreen();
  });

  it('plans a cab journey: destination, routes by car, deadline from the chosen route, and vehicle number', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cab / auto / car' }));
    await searchAndPick('Search for your destination', 'powai', /^Powai/);
    expect(screen.getByText('To: Powai')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Show routes' }));
    expect(auth.compareRoutes).toHaveBeenCalledWith({ latitude: 19.018, longitude: 72.843 }, { latitude: 19.1176, longitude: 72.906 }, 'CAR');

    // Both routes are listed with time, distance and reports, and drawn on the map. Nothing is "recommended".
    expect(screen.getByRole('radio', { name: 'Route 1: about 14 min, 8.9 km, No reports' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Route 2: about 25 min, 9.6 km, 2 reports (1 verified)' })).toBeOnTheScreen();
    expect(fake.sources['journey-routes'].data.features).toHaveLength(2);
    expect(screen.getByText(/Times are estimates without live traffic/)).toBeOnTheScreen();
    expect(screen.queryByText(/recommended|safest/i)).toBeNull();

    // The first route is chosen, and the deadline is its time rounded up to 5 minutes plus 10.
    expect(screen.getByLabelText('25 minutes from now')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: /^Route 2/ }));
    expect(screen.getByLabelText('35 minutes from now')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: '+5' }));
    expect(screen.getByLabelText('40 minutes from now')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('Vehicle number (optional)'), '  mh 01   ab 1234 ');
    await fireEvent.press(screen.getByRole('button', { name: /Start Safe Journey/ }));

    expect(auth.startWalk).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'CAR',
        durationMinutes: 40,
        destinationLatitude: 19.1176,
        destinationLongitude: 72.906,
        vehicleNumber: 'MH 01 AB 1234',
        route: { line: LINE, distanceMeters: 9600, durationSeconds: 1500 },
      }),
    );
  });

  it('can start from a searched place instead of the current location', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await searchAndPick('Search for your destination', 'powai', /^Powai/);
    await fireEvent.press(screen.getByRole('button', { name: 'Change starting place' }));
    await searchAndPick("Search for where you're starting", 'andheri', /^Andheri Station/);
    expect(screen.getByText('From: Andheri Station (W)')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Show routes' }));
    expect(auth.compareRoutes).toHaveBeenCalledWith({ latitude: 19.1197, longitude: 72.8461 }, expect.anything(), 'WALK');
    expect(locateOnce).not.toHaveBeenCalled();
  });

  it('bus, metro and train journeys are a timer: no routes, no vehicle number', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Bus / metro / train' }));
    expect(screen.getByText(/can't plan bus, metro or train routes/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Show routes' })).toBeNull();
    expect(screen.queryByLabelText('Vehicle number (optional)')).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: '45 minutes' }));
    await fireEvent.press(screen.getByRole('button', { name: /Start Safe Journey/ }));
    const sent = auth.startWalk.mock.calls[0][0];
    expect(sent).toEqual(expect.objectContaining({ mode: 'TRANSIT', durationMinutes: 45 }));
    expect(sent.route).toBeUndefined();
  });

  it('changing how you travel clears the routes', async () => {
    withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cab / auto / car' }));
    await searchAndPick('Search for your destination', 'powai', /^Powai/);
    await fireEvent.press(screen.getByRole('button', { name: 'Show routes' }));
    expect(screen.getByRole('radio', { name: /^Route 1/ })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Cycle' }));
    expect(screen.queryByRole('radio', { name: /^Route 1/ })).toBeNull();
  });

  it("explains a route problem, and still lets you start with a timer", async () => {
    const auth = withServer({
      compareRoutes: jest.fn().mockRejectedValue(new ApiError('http', 503, 'Route service busy', 'The route service is busy right now. Please try again in a few minutes.')),
    });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cab / auto / car' }));
    await searchAndPick('Search for your destination', 'powai', /^Powai/);
    await fireEvent.press(screen.getByRole('button', { name: 'Show routes' }));
    expect(await screen.findByText('The route service is busy right now. Please try again in a few minutes.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /Start Safe Journey/ }));
    expect(auth.startWalk).toHaveBeenCalledWith(expect.objectContaining({ destinationLatitude: 19.1176, durationMinutes: 20 }));
  });

  it('checks the distance for the way of travelling before asking the server', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await searchAndPick('Search for your destination', 'powai', /^Powai/); // about 13 km: too far to walk
    await fireEvent.press(screen.getByRole('button', { name: 'Show routes' }));
    expect(screen.getByText('Pick a destination within 10 km to compare walking routes.')).toBeOnTheScreen();
    expect(auth.compareRoutes).not.toHaveBeenCalled();
  });

  it('refuses a vehicle number with odd characters', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cab / auto / car' }));
    await fireEvent.changeText(screen.getByLabelText('Vehicle number (optional)'), 'MH01<AB>');
    await fireEvent.press(screen.getByRole('button', { name: /Start Safe Journey/ }));
    expect(screen.getByText(/Use up to 20 letters, digits, spaces or hyphens/)).toBeOnTheScreen();
    expect(auth.startWalk).not.toHaveBeenCalled();
  });

  it('still starts when notifications are refused, and says there will be no reminders', async () => {
    const auth = withServer();
    N.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false } as never);
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: /Start Safe Journey/ }));
    expect(auth.startWalk).toHaveBeenCalled();
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(await screen.findByText(/Notifications are off, so you won't get reminders/)).toBeOnTheScreen();
  });

  it('shows the error and stays on setup if the server cannot start it', async () => {
    withServer({ startWalk: jest.fn().mockRejectedValue(new ApiError('network')) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: /Start Safe Journey/ }));
    expect(await screen.findByText(/internet connection/i)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /Start Safe Journey/ })).toBeOnTheScreen();
  });
});

describe('Safe Journey: during the journey', () => {
  it('shares the position every minute while open, and counts down', async () => {
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    expect(await screen.findByText('20:00')).toBeOnTheScreen();
    expect(auth.walkLocation).toHaveBeenCalledWith('w1', { latitude: 19.02, longitude: 72.84, accuracyMeters: 9 });

    await act(async () => {
      jest.advanceTimersByTime(65_000);
    });
    expect(screen.getByText('18:55')).toBeOnTheScreen();
    expect(auth.walkLocation).toHaveBeenCalledTimes(2); // not moving: once a minute
  });

  it('shares it sooner after moving 100 m', async () => {
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await screen.findByText('20:00');
    (locateForSos as jest.Mock).mockResolvedValue({ latitude: 19.0215, longitude: 72.84, accuracyMeters: 9 }); // about 170 m on
    await act(async () => {
      jest.advanceTimersByTime(16_000);
    });
    expect(auth.walkLocation).toHaveBeenCalledTimes(2);
    expect(auth.walkLocation).toHaveBeenLastCalledWith('w1', { latitude: 19.0215, longitude: 72.84, accuracyMeters: 9 });
  });

  it('does not send the position while the app is in the background', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await screen.findByText('20:00');
    expect(auth.walkLocation).not.toHaveBeenCalled();
  });

  it('shows how a cab journey is going: vehicle, route on the map, and time left by the route', async () => {
    (locateForSos as jest.Mock).mockResolvedValue({ latitude: 19.009, longitude: 72.84, accuracyMeters: 9 }); // halfway
    const cab = walk({
      mode: 'CAR',
      vehicleNumber: 'MH 01 AB 1234',
      destinationLatitude: 19.018,
      destinationLongitude: 72.84,
      route: { line: LINE, distanceMeters: 2000, durationSeconds: 1200 },
    });
    withServer({ activeWalk: jest.fn().mockResolvedValue(cab), walkLocation: jest.fn().mockResolvedValue(cab) });
    await render(<WalkScreen />);
    expect(await screen.findByText('By cab, auto or car · vehicle MH 01 AB 1234')).toBeOnTheScreen();
    expect(fake.sources['journey-routes'].data.features[0].geometry.coordinates).toEqual(LINE);
    expect(screen.getByTestId('user-location')).toBeOnTheScreen();
    expect(await screen.findByText('About 10 min to go on your route (estimate, no live traffic).')).toBeOnTheScreen();
  });

  it('gives no estimate when away from the chosen route', async () => {
    (locateForSos as jest.Mock).mockResolvedValue({ latitude: 19.009, longitude: 72.8495, accuracyMeters: 9 }); // about 1 km east
    const routed = walk({ destinationLatitude: 19.018, destinationLongitude: 72.84, route: { line: LINE, distanceMeters: 2000, durationSeconds: 1200 } });
    withServer({ activeWalk: jest.fn().mockResolvedValue(routed), walkLocation: jest.fn().mockResolvedValue(routed) });
    await render(<WalkScreen />);
    expect(await screen.findByText("You're away from your chosen route, so there's no time estimate.")).toBeOnTheScreen();
  });

  it('asks to check in once overdue, with the SOS countdown', async () => {
    withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    jest.setSystemTime(NOW + 22 * 60_000);
    await render(<WalkScreen />);
    expect(await screen.findByText('SOS starts in')).toBeOnTheScreen();
    expect(screen.getByText('8:00')).toBeOnTheScreen();
    expect(screen.getByText('Check in now')).toBeOnTheScreen();
  });

  it("\"I've arrived\" ends the journey and cancels the reminders", async () => {
    N.getAllScheduledNotificationsAsync.mockResolvedValue([{ identifier: 'safe-walk-due' }] as never);
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: "I've arrived safely" }));
    expect(auth.arriveWalk).toHaveBeenCalledWith('w1');
    expect(await screen.findByText('Glad you made it')).toBeOnTheScreen();
    expect(screen.getByText(/the route and vehicle number are deleted/)).toBeOnTheScreen();
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith('safe-walk-due');
  });

  it('adds 5, 10, 15 or 30 minutes and moves the reminders', async () => {
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    for (const label of ['+5 min', '+15 min', '+30 min']) {
      expect(await screen.findByRole('button', { name: label })).toBeOnTheScreen();
    }
    await fireEvent.press(screen.getByRole('button', { name: '+10 min' }));
    expect(auth.extendWalk).toHaveBeenCalledWith('w1', 10);
    expect(N.scheduleNotificationAsync).toHaveBeenCalled();
    expect(await screen.findByText('30:00')).toBeOnTheScreen();
  });

  it('ends the journey only after confirming', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'End journey without arriving' }));
    expect(auth.cancelWalk).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2]!;
    await act(async () => {
      buttons.find((b) => b.text === 'End journey')!.onPress!();
    });
    expect(auth.cancelWalk).toHaveBeenCalledWith('w1');
    expect(await screen.findByText('Safe Journey ended')).toBeOnTheScreen();
  });

  it('shows when the server has started an SOS, in test mode, and opens it', async () => {
    const escalated = walk({ status: 'ESCALATED', sosEventId: 'sos-1' });
    const activeWalk = jest.fn().mockResolvedValueOnce(walk()).mockResolvedValue(null);
    withServer({ activeWalk, walkLocation: jest.fn().mockResolvedValue(escalated) });
    await render(<WalkScreen />);
    expect(await screen.findByText('SOS started')).toBeOnTheScreen();
    expect(screen.getByText(/Nobody was alerted/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Open the SOS' }));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/sos', params: { view: '1' } });
  });
});

describe('Safe Journey: sharing with the screen off', () => {
  it('starts it with the journey and says it keeps sharing while the notification shows', async () => {
    trackingWorks();
    withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: /Start Safe Journey/ }));
    expect(startJourneyTracking).toHaveBeenCalledWith('w1');
    expect(await screen.findByText(/keeps being shared with the screen off while the "Safe Journey is on" notification shows/)).toBeOnTheScreen();
    expect(screen.queryByText(/Sharing with the screen off couldn't start/)).toBeNull();
  });

  it("says so if it couldn't start, and the screen keeps sharing while open", async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: /Start Safe Journey/ }));
    expect(await screen.findByText(/Sharing with the screen off couldn't start, so keep this screen open/)).toBeOnTheScreen();
    expect(screen.getByText(/Keep this screen open to keep sharing it/)).toBeOnTheScreen();
    expect(auth.walkLocation).toHaveBeenCalled();
  });

  it('when it is running, the screen leaves the sending to it (no double updates)', async () => {
    trackingWorks();
    await startJourneyTracking('w1');
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await screen.findByText('20:00');
    await act(async () => {
      jest.advanceTimersByTime(65_000);
    });
    expect(auth.walkLocation).not.toHaveBeenCalled();
  });

  it('starts it again when an active journey is opened and it is not running (for example after a restart)', async () => {
    trackingWorks();
    withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await screen.findByText('20:00');
    expect(startJourneyTracking).toHaveBeenCalledWith('w1');
  });

  it.each([
    ["I've arrived safely", 'arriveWalk'],
  ])('stops it when the journey ends (%s)', async (button) => {
    trackingWorks();
    withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: button }));
    await screen.findByText('Glad you made it');
    expect(stopJourneyTracking).toHaveBeenCalled();
  });

  it('stops it when the server has started an SOS', async () => {
    const escalated = walk({ status: 'ESCALATED', sosEventId: 'sos-1' });
    withServer({ activeWalk: jest.fn().mockResolvedValueOnce(walk()).mockResolvedValue(null), walkLocation: jest.fn().mockResolvedValue(escalated) });
    await render(<WalkScreen />);
    await screen.findByText('SOS started');
    expect(stopJourneyTracking).toHaveBeenCalled();
  });
});

describe('Safe Journey: loading', () => {
  it('offers to try again when the journey cannot be loaded', async () => {
    const activeWalk = jest.fn().mockRejectedValueOnce(new ApiError('network')).mockResolvedValue(null);
    withServer({ activeWalk });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /Start Safe Journey/ })).toBeOnTheScreen();
  });

  it('always shows that Safe Journey is not an emergency service', async () => {
    withServer();
    await render(<WalkScreen />);
    expect(await screen.findByText(/In an emergency in India, call 112/)).toBeOnTheScreen();
  });
});
