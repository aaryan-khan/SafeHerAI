import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { useLocalSearchParams } from 'expo-router';
import { ApiError } from '@/api/client';
import type { RouteComparison, RouteOption } from '@/api/routes';
import { useAuth } from '@/auth/AuthContext';
import RoutesScreen from '@/app/routes';

/**
 * Stand-in for the native map: `fake.center` is where the pin is (the middle of the map),
 * and the sources record what the screen asked the map to draw. Looks can only be checked on the phone.
 */
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const fake: Record<string, any> = { center: [72.843, 19.018], flyTo: jest.fn(), fitBounds: jest.fn(), sources: {} };
  return {
    fake,
    Map: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({ getCenter: async () => fake.center }));
      return React.createElement(View, null, props.children);
    }),
    Camera: React.forwardRef((_props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({ jumpTo: jest.fn(), flyTo: fake.flyTo, fitBounds: fake.fitBounds }));
      return null;
    }),
    GeoJSONSource: (props: any) => {
      fake.sources[props.id] = props;
      return React.createElement(View, null, props.children);
    },
    Layer: () => null,
    NativeUserLocation: () => React.createElement(View, { testID: 'user-dot' }),
  };
});
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(),
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const location = Location as jest.Mocked<typeof Location>;
const { fake } = jest.requireMock('@maplibre/maplibre-react-native') as { fake: Record<string, any> };

const NO_CATEGORIES = { HARASSMENT: 0, STALKING: 0, POOR_LIGHTING: 0, UNSAFE_CROWD: 0, OTHER: 0 };
const START = [72.843, 19.018];
const END = [72.838, 19.027];

function option(number: number, overrides: Partial<RouteOption['reports']> = {}): RouteOption {
  return {
    number,
    distanceMeters: [1563, 1714, 2284][number - 1],
    durationSeconds: [1125, 1234, 1644][number - 1],
    line: [START as [number, number], [72.84 + number * 0.001, 19.022], END as [number, number]],
    reports: { total: 0, verified: 0, includesDemo: false, byCategory: NO_CATEGORIES, dataLevel: 'NONE', ...overrides },
  };
}

function comparison(overrides: Partial<RouteComparison> = {}): RouteComparison {
  return {
    routes: [
      option(1),
      option(2, { total: 2, verified: 1, includesDemo: true, byCategory: { ...NO_CATEGORIES, HARASSMENT: 2 }, dataLevel: 'LIMITED' }),
      option(3),
    ],
    corridorMeters: 50,
    windowDays: 90,
    from: '2026-09-11T00:00:00Z',
    to: '2026-12-10T00:00:00Z',
    includesDemo: true,
    attribution: 'Routes © openrouteservice.org by HeiGIT · Map data © OpenStreetMap contributors',
    ...overrides,
  };
}

function withServer(compareRoutes: jest.Mock) {
  (useAuth as jest.Mock).mockReturnValue({ compareRoutes });
  return compareRoutes;
}

/** Sets the start where the map is now, then moves the map to END and compares. */
async function pickBothPoints() {
  fake.center = START;
  await fireEvent.press(screen.getByRole('button', { name: 'Set start here' }));
  fake.center = END;
  await fireEvent.press(screen.getByRole('button', { name: 'Compare routes to here' }));
}

beforeEach(() => {
  jest.clearAllMocks();
  fake.sources = {};
  fake.center = START;
  location.getForegroundPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true } as never);
  (useLocalSearchParams as jest.Mock).mockReturnValue({ lat: '19.018', lon: '72.843' });
});

describe('RoutesScreen: picking the points', () => {
  it('starts with step 1 and says where the points are sent', async () => {
    withServer(jest.fn());
    await render(<RoutesScreen />);

    expect(screen.getByText(/Step 1 of 2/)).toBeOnTheScreen();
    expect(screen.getByTestId('start-pin')).toBeOnTheScreen();
    expect(screen.getByText(/sent to OpenRouteService\. SafeHerAI doesn't store them/)).toBeOnTheScreen();
  });

  it('sends the two map positions the user picked, as start and end', async () => {
    const compareRoutes = withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);

    fake.center = START;
    await fireEvent.press(screen.getByRole('button', { name: 'Set start here' }));
    expect(screen.getByText(/Step 2 of 2/)).toBeOnTheScreen();
    expect(screen.getByTestId('end-pin')).toBeOnTheScreen();
    expect(fake.sources['route-points'].data.features).toHaveLength(1);

    fake.center = END;
    await fireEvent.press(screen.getByRole('button', { name: 'Compare routes to here' }));
    expect(compareRoutes).toHaveBeenCalledWith(
      { latitude: 19.018, longitude: 72.843 },
      { latitude: 19.027, longitude: 72.838 },
    );
  });

  it('checks the distance on the phone first, without calling the server', async () => {
    const compareRoutes = withServer(jest.fn());
    await render(<RoutesScreen />);

    fake.center = START;
    await fireEvent.press(screen.getByRole('button', { name: 'Set start here' }));
    // About 10 m away
    fake.center = [72.843, 19.0181];
    await fireEvent.press(screen.getByRole('button', { name: 'Compare routes to here' }));

    expect(screen.getByText(/too close together/)).toBeOnTheScreen();
    expect(compareRoutes).not.toHaveBeenCalled();
  });

  it('moves the pin to the current location when asked', async () => {
    withServer(jest.fn());
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true } as never);
    location.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: 19.02, longitude: 72.84, accuracy: 12 } } as never);
    await render(<RoutesScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Use my current location' }));

    expect(fake.flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [72.84, 19.02] }));
    expect(screen.getByText(/accurate to about 12 m/)).toBeOnTheScreen();
    expect(screen.getByTestId('user-dot')).toBeOnTheScreen();
  });

  it('can go back and change the start', async () => {
    withServer(jest.fn());
    await render(<RoutesScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Set start here' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Change start' }));
    expect(screen.getByText(/Step 1 of 2/)).toBeOnTheScreen();
    expect(fake.sources['route-points'].data.features).toHaveLength(0);
  });
});

describe('RoutesScreen: results', () => {
  it('lists the routes shortest first with plain facts, and zooms to show them', async () => {
    withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);
    await pickBothPoints();

    expect(screen.getByRole('radio', { name: 'Route 1: 1.6 km, about 19 min on foot. No reports.' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Route 2: 1.7 km, about 21 min on foot. 2 reports (1 verified).' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: /Route 3: 2\.3 km/ })).toBeOnTheScreen();
    expect(screen.getByText('Harassment 2')).toBeOnTheScreen();
    expect(fake.fitBounds).toHaveBeenCalledWith([72.838, 19.018, 72.843, 19.027], expect.any(Object));
    expect(fake.sources.routes.data.features).toHaveLength(3);
  });

  it('is honest about what the numbers mean, and labels demo data', async () => {
    withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);
    await pickBothPoints();

    expect(screen.getByText(/Fewer reports doesn't mean a route is safe/)).toBeOnTheScreen();
    expect(screen.getByText(/within 50 m of each route in the last 90 days/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Demo data')).toBeOnTheScreen();
    expect(screen.getByLabelText('DEMO')).toBeOnTheScreen();
    expect(screen.getByText(/made-up DEMO reports/)).toBeOnTheScreen();
    expect(screen.getByText(/openrouteservice\.org by HeiGIT/)).toHaveTextContent(/call 112/);
  });

  it('never recommends a route', async () => {
    withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);
    await pickBothPoints();

    expect(screen.queryByText(/recommend|best route|safest|safer/i)).toBeNull();
    expect(screen.queryByLabelText(/recommend|best|safest|safer/i)).toBeNull();
  });

  it('selecting a route card highlights that route on the map', async () => {
    withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);
    await pickBothPoints();
    expect(screen.getByRole('radio', { name: /Route 1:/ })).toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: /Route 2:/ }));

    expect(screen.getByRole('radio', { name: /Route 2:/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Route 1:/ })).not.toBeChecked();
    const features = fake.sources.routes.data.features;
    // The selected route is drawn last, on top.
    expect(features[features.length - 1].properties).toMatchObject({ number: 2, selected: true });
  });

  it('tapping a route line on the map selects it too', async () => {
    withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);
    await pickBothPoints();

    await act(async () => {
      fake.sources.routes.onPress({ stopPropagation: jest.fn(), nativeEvent: { features: [{ properties: { number: 3 } }] } });
    });
    expect(screen.getByRole('radio', { name: /Route 3:/ })).toBeChecked();
  });

  it('can change the destination or start over', async () => {
    withServer(jest.fn().mockResolvedValue(comparison()));
    await render(<RoutesScreen />);
    await pickBothPoints();

    await fireEvent.press(screen.getByRole('button', { name: 'Change destination' }));
    expect(screen.getByText(/Step 2 of 2/)).toBeOnTheScreen();
    expect(fake.sources.routes.data.features).toHaveLength(0);

    fake.center = END;
    await fireEvent.press(screen.getByRole('button', { name: 'Compare routes to here' }));
    await fireEvent.press(screen.getByRole('button', { name: 'New comparison' }));
    expect(screen.getByText(/Step 1 of 2/)).toBeOnTheScreen();
  });
});

describe('RoutesScreen: problems', () => {
  it("shows the server's explanation and can try again", async () => {
    const compareRoutes = withServer(
      jest
        .fn()
        .mockRejectedValueOnce(new ApiError('http', 503, 'Route service busy', 'The route service is busy right now. Please try again in a few minutes.'))
        .mockResolvedValueOnce(comparison()),
    );
    await render(<RoutesScreen />);
    await pickBothPoints();

    expect(screen.getByText('The route service is busy right now. Please try again in a few minutes.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(compareRoutes).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('radio', { name: /Route 1:/ })).toBeOnTheScreen();
  });

  it('explains when there is no walking route', async () => {
    withServer(
      jest.fn().mockRejectedValue(new ApiError('http', 422, 'No walking route', 'No walking route was found. Move the pins closer to a road or path and try again.')),
    );
    await render(<RoutesScreen />);
    await pickBothPoints();

    expect(screen.getByText(/No walking route was found/)).toBeOnTheScreen();
    expect(screen.getByText(/Step 2 of 2/)).toBeOnTheScreen();
  });

  it('says when the SafeHerAI server cannot be reached', async () => {
    withServer(jest.fn().mockRejectedValue(new ApiError('network')));
    await render(<RoutesScreen />);
    await pickBothPoints();

    expect(screen.getByText(/Can't reach the SafeHerAI server/)).toBeOnTheScreen();
  });
});
