import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { ApiError } from '@/api/client';
import type { Incident, IncidentPage } from '@/api/incidents';
import { useAuth } from '@/auth/AuthContext';
import MapScreen from '@/app/(tabs)/map';

/**
 * The real map is native code that can't run in tests. This stand-in records the props
 * the screen gives it, so tests can play the part of the map ("finished loading", "marker tapped").
 * What the map actually LOOKS like can only be checked on the phone.
 */
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const fake: Record<string, any> = { bounds: [72.8, 19.0, 72.9, 19.1], flyTo: jest.fn() };
  return {
    fake,
    Map: React.forwardRef((props: any, ref: any) => {
      fake.map = props;
      React.useImperativeHandle(ref, () => ({ getBounds: async () => fake.bounds, getCenter: async () => [72.85, 19.05] }));
      return React.createElement(View, { testID: 'map' }, props.children);
    }),
    Camera: React.forwardRef((_props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({ flyTo: fake.flyTo }));
      return null;
    }),
    GeoJSONSource: (props: any) => {
      fake.sources = { ...fake.sources, [props.id]: props };
      if (props.id === 'incidents') fake.source = props;
      return React.createElement(View, null, props.children);
    },
    Layer: () => null,
    NativeUserLocation: () => React.createElement(View, { testID: 'user-location' }),
  };
});
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const { fake } = jest.requireMock('@maplibre/maplibre-react-native') as { fake: Record<string, any> };
const location = Location as jest.Mocked<typeof Location>;

function incident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: 'i1',
    category: 'POOR_LIGHTING',
    description: 'DEMO: made-up report for testing the map. Not a real incident.',
    descriptionPending: false,
    latitude: 19.05,
    longitude: 72.85,
    occurredAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    verificationStatus: 'VERIFIED',
    isDemo: true,
    ...overrides,
  };
}

function withServer(incidentsInArea: jest.Mock, areaSummary: jest.Mock = jest.fn()) {
  (useAuth as jest.Mock).mockReturnValue({ incidentsInArea, areaSummary });
  return incidentsInArea;
}

function summaryOf(overrides: Record<string, unknown> = {}) {
  return {
    radiusMeters: 500,
    windowDays: 90,
    from: '2026-08-11T00:00:00Z',
    to: '2026-11-09T00:00:00Z',
    total: 3,
    verified: 1,
    previousTotal: 1,
    includesDemo: true,
    byCategory: { HARASSMENT: 2, STALKING: 0, POOR_LIGHTING: 1, UNSAFE_CROWD: 0, OTHER: 0 },
    byTimeOfDay: { MORNING: 0, AFTERNOON: 1, EVENING: 0, NIGHT: 2 },
    dataLevel: 'LIMITED',
    ...overrides,
  };
}

const NO_REPORTS = { items: [], truncated: false };

/** Pretend the map has finished drawing, which triggers the first load. */
async function mapLoaded() {
  await act(async () => {
    await fake.map.onDidFinishLoadingMap();
  });
}

function permission(granted: boolean, canAskAgain = true) {
  location.getForegroundPermissionsAsync.mockResolvedValue({ granted, canAskAgain } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  fake.bounds = [72.8, 19.0, 72.9, 19.1];
  permission(false);
});

describe('MapScreen: reports', () => {
  it('loads reports for the visible area and labels demo data clearly', async () => {
    const server = withServer(
      jest.fn().mockResolvedValue({ items: [incident(), incident({ id: 'i2', isDemo: true })], truncated: false }),
    );
    await render(<MapScreen />);
    await mapLoaded();

    expect(server).toHaveBeenCalledWith({ minLon: 72.8, minLat: 19.0, maxLon: 72.9, maxLat: 19.1 });
    expect(screen.getByText('2 reports in this area')).toBeOnTheScreen();
    expect(screen.getByLabelText('Demo data')).toBeOnTheScreen();
    expect(screen.getByText(/made-up DEMO reports/)).toBeOnTheScreen();
    expect(screen.getByText(/Fewer reports doesn't mean an area is safe/)).toBeOnTheScreen();
    expect(fake.source.data.features).toHaveLength(2);
  });

  it('shows no demo warning when there is no demo data', async () => {
    withServer(jest.fn().mockResolvedValue({ items: [incident({ isDemo: false })], truncated: false }));
    await render(<MapScreen />);
    await mapLoaded();

    expect(screen.getByText('1 report in this area')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Demo data')).toBeNull();
  });

  it('asks the user to zoom in instead of calling the server for a huge area', async () => {
    const server = withServer(jest.fn());
    fake.bounds = [68, 8, 97, 37];
    await render(<MapScreen />);
    await mapLoaded();

    expect(screen.getByText('Zoom in to see reports')).toBeOnTheScreen();
    expect(server).not.toHaveBeenCalled();
  });

  it('explains a failed load and can retry', async () => {
    const server = withServer(jest.fn().mockRejectedValueOnce(new ApiError('network')));
    await render(<MapScreen />);
    await mapLoaded();

    const retry = screen.getByRole('button', { name: /Can't reach the SafeHerAI server.*Tap to retry/ });
    server.mockResolvedValueOnce({ items: [], truncated: false });
    await fireEvent.press(retry);
    expect(await screen.findByText('No reports in this area')).toBeOnTheScreen();
  });

  it('ignores an old answer that arrives after a newer one', async () => {
    let answerFirst: (page: IncidentPage) => void = () => {};
    const server = withServer(
      jest
        .fn()
        .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
        .mockResolvedValueOnce({ items: [incident({ id: 'new', isDemo: false })], truncated: false }),
    );
    await render(<MapScreen />);
    await act(async () => {
      fake.map.onDidFinishLoadingMap(); // first request: still waiting
    });
    await mapLoaded(); // second request: answered
    await act(async () => answerFirst({ items: [incident({ id: 'old-1' }), incident({ id: 'old-2' })], truncated: false }));

    expect(server).toHaveBeenCalledTimes(2);
    expect(screen.getByText('1 report in this area')).toBeOnTheScreen();
    expect(fake.source.data.features.map((f: { id: string }) => f.id)).toEqual(['new']);
  });

  it('shows details when a marker is tapped, and hides them again', async () => {
    withServer(jest.fn().mockResolvedValue({ items: [incident({ verificationStatus: 'UNVERIFIED' })], truncated: false }));
    await render(<MapScreen />);
    await mapLoaded();

    const stopPropagation = jest.fn();
    await act(async () => fake.source.onPress({ stopPropagation, nativeEvent: { features: [{ properties: { id: 'i1' } }] } }));

    expect(stopPropagation).toHaveBeenCalled();
    expect(screen.getByText('Poor lighting')).toBeOnTheScreen();
    expect(screen.getByText('2 h ago')).toBeOnTheScreen();
    expect(screen.getByLabelText('Unverified')).toBeOnTheScreen();
    expect(screen.getByLabelText('DEMO')).toBeOnTheScreen();
    expect(screen.getByText('Not yet checked by a moderator.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByText('Poor lighting')).toBeNull();
    expect(screen.getByText(/call/)).toHaveTextContent(/112/);
  });
});

describe('MapScreen: place search', () => {
  it('searches near the middle of the map and flies to the chosen place', async () => {
    const searchPlaces = jest.fn().mockResolvedValue({
      places: [{ name: 'Andheri Station (W)', detail: 'Mumbai, Maharashtra', latitude: 19.1197, longitude: 72.8461, kind: 'bus_stop' }],
      attribution: 'Search by HeiGIT (Photon)',
    });
    (useAuth as jest.Mock).mockReturnValue({ incidentsInArea: jest.fn().mockResolvedValue(NO_REPORTS), areaSummary: jest.fn(), searchPlaces });
    await render(<MapScreen />);
    await mapLoaded();

    await fireEvent.changeText(screen.getByTestId('place-search-input'), 'andheri station');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(searchPlaces).toHaveBeenCalledWith({ query: 'andheri station', near: { latitude: 19.05, longitude: 72.85 } });

    await fireEvent.press(screen.getByRole('button', { name: 'Andheri Station (W), Mumbai, Maharashtra' }));
    expect(fake.flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [72.8461, 19.1197], zoom: 15 }));
  });
});

describe('MapScreen: reporting', () => {
  it('opens the report form at the middle of the map', async () => {
    withServer(jest.fn().mockResolvedValue({ items: [], truncated: false }));
    await render(<MapScreen />);
    await mapLoaded();

    await fireEvent.press(screen.getByRole('button', { name: 'Report an incident here' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/report', params: { lat: '19.05', lon: '72.85' } });
  });

  it('opens route comparison at the middle of the map', async () => {
    withServer(jest.fn().mockResolvedValue({ items: [], truncated: false }));
    await render(<MapScreen />);
    await mapLoaded();

    await fireEvent.press(screen.getByRole('button', { name: 'Compare walking routes' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/routes', params: { lat: '19.05', lon: '72.85' } });
  });

  it('says when a report has details waiting for a moderator', async () => {
    withServer(
      jest.fn().mockResolvedValue({
        items: [incident({ isDemo: false, description: null, descriptionPending: true })],
        truncated: false,
      }),
    );
    await render(<MapScreen />);
    await mapLoaded();
    await act(async () => fake.source.onPress({ stopPropagation: jest.fn(), nativeEvent: { features: [{ properties: { id: 'i1' } }] } }));

    expect(screen.getByText(/after a moderator has checked them/)).toBeOnTheScreen();
  });
});

describe('MapScreen: area summary', () => {
  const open = () => fireEvent.press(screen.getByRole('button', { name: /What's reported here/ }));

  it('summarises the middle of the map with plain numbers and honesty notes', async () => {
    const areaSummary = jest.fn().mockResolvedValue(summaryOf());
    withServer(jest.fn().mockResolvedValue(NO_REPORTS), areaSummary);
    await render(<MapScreen />);
    await mapLoaded();
    expect(screen.queryByTestId('summary-crosshair')).toBeNull();

    await open();

    expect(areaSummary).toHaveBeenCalledWith(19.05, 72.85, 500);
    expect(screen.getByText('Reported within about 500 m')).toBeOnTheScreen();
    expect(screen.getByLabelText('3 reports, 1 verified')).toBeOnTheScreen();
    expect(screen.getByLabelText('Includes demo data')).toBeOnTheScreen();
    expect(screen.getByText('Only 3 reports: too few to show a pattern.')).toBeOnTheScreen();
    expect(screen.getByText('90 days before that: 1 report.')).toBeOnTheScreen();

    // Compact at first, so the map stays visible; the bars open on request.
    expect(screen.queryByLabelText('Harassment: 2')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Show breakdown' }));
    expect(screen.getByLabelText('Harassment: 2')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/Unsafe crowd/)).toBeNull(); // categories with 0 are left out
    expect(screen.getByLabelText('Night · 9 pm – 5 am: 2')).toBeOnTheScreen();
    expect(within(screen.getByTestId('area-summary')).getByText(/Fewer reports doesn't mean an area is safe/)).toBeOnTheScreen();
    // The top panel drops its notes while the summary shows them, so the two never overlap.
    expect(screen.getAllByText(/Fewer reports doesn't mean an area is safe/)).toHaveLength(1);
    expect(screen.queryByText(/made-up DEMO reports for testing/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Hide breakdown' }));
    expect(screen.queryByLabelText('Harassment: 2')).toBeNull();
    expect(screen.getByTestId('summary-crosshair')).toBeOnTheScreen();
    expect(fake.sources['summary-area'].data.geometry.type).toBe('Polygon');
  });

  it('asks again when the radius changes', async () => {
    const areaSummary = jest.fn().mockResolvedValue(summaryOf());
    withServer(jest.fn().mockResolvedValue(NO_REPORTS), areaSummary);
    await render(<MapScreen />);
    await mapLoaded();
    await open();

    await fireEvent.press(screen.getByRole('radio', { name: '1 km' }));

    expect(areaSummary).toHaveBeenLastCalledWith(19.05, 72.85, 1000);
    expect(screen.getByText('Reported within about 1 km')).toBeOnTheScreen();
  });

  it('follows the middle of the map when it is moved', async () => {
    const areaSummary = jest.fn().mockResolvedValue(summaryOf());
    withServer(jest.fn().mockResolvedValue(NO_REPORTS), areaSummary);
    await render(<MapScreen />);
    await mapLoaded();
    await open();

    await act(async () => {
      fake.map.onRegionDidChange({ nativeEvent: { bounds: [72.85, 19.05, 72.95, 19.15], center: [72.9, 19.1] } });
      await new Promise((resolve) => setTimeout(resolve, 450)); // the screen waits a moment after the map stops
    });

    expect(areaSummary).toHaveBeenLastCalledWith(19.1, 72.9, 500);
  });

  it('says plainly when nothing has been reported, without calling the area safe', async () => {
    withServer(
      jest.fn().mockResolvedValue(NO_REPORTS),
      jest.fn().mockResolvedValue(
        summaryOf({
          total: 0,
          verified: 0,
          previousTotal: 0,
          includesDemo: false,
          dataLevel: 'NONE',
          byCategory: { HARASSMENT: 0, STALKING: 0, POOR_LIGHTING: 0, UNSAFE_CROWD: 0, OTHER: 0 },
          byTimeOfDay: { MORNING: 0, AFTERNOON: 0, EVENING: 0, NIGHT: 0 },
        }),
      ),
    );
    await render(<MapScreen />);
    await mapLoaded();
    await open();

    expect(screen.getByLabelText('0 reports, 0 verified')).toBeOnTheScreen();
    expect(screen.getByText(/does not mean nothing happened/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Show breakdown' })).toBeNull(); // nothing to break down
    expect(screen.queryByLabelText('Includes demo data')).toBeNull();
  });

  it('can retry after an error, and closes again', async () => {
    const areaSummary = jest.fn().mockRejectedValueOnce(new ApiError('network')).mockResolvedValueOnce(summaryOf());
    withServer(jest.fn().mockResolvedValue(NO_REPORTS), areaSummary);
    await render(<MapScreen />);
    await mapLoaded();
    await open();

    await fireEvent.press(screen.getByRole('button', { name: /Can't reach the SafeHerAI server.*Tap to retry/ }));
    expect(await screen.findByLabelText('3 reports, 1 verified')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Close summary' }));
    expect(screen.queryByTestId('area-summary')).toBeNull();
    expect(screen.getByText(/Fewer reports doesn't mean an area is safe/)).toBeOnTheScreen(); // top panel note is back
    expect(screen.queryByTestId('summary-crosshair')).toBeNull();
    expect(screen.getByText(/call/)).toHaveTextContent(/112/);
  });
});

describe('MapScreen: location', () => {
  it('asks for location only when the user taps the button, then centres the map', async () => {
    withServer(jest.fn().mockResolvedValue({ items: [], truncated: false }));
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true } as never);
    location.getLastKnownPositionAsync.mockResolvedValue({ coords: { latitude: 19.1, longitude: 72.9 } } as never);
    await render(<MapScreen />);
    await mapLoaded();

    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(screen.queryByTestId('user-location')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Show my location on the map' }));

    expect(location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(fake.flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [72.9, 19.1] }));
    expect(screen.getByTestId('user-location')).toBeOnTheScreen();
  });

  it('keeps working when location is refused for good, and points to Settings', async () => {
    withServer(jest.fn().mockResolvedValue({ items: [], truncated: false }));
    permission(false, false);
    await render(<MapScreen />);
    await mapLoaded();

    await fireEvent.press(screen.getByRole('button', { name: 'Show my location on the map' }));

    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(screen.getByText(/Location permission is off/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeOnTheScreen();
    expect(screen.getByText('No reports in this area')).toBeOnTheScreen();
  });
});
