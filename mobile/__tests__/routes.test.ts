import { ApiError } from '@/api/client';
import {
  MAX_ROUTE_METERS,
  ROUTE_COLORS,
  boundsOf,
  checkPoints,
  formatDistance,
  formatDuration,
  metresBetween,
  reportedCategories,
  routeErrorMessage,
  routeFeatures,
  routeReportsText,
  type RouteOption,
} from '@/api/routes';
import { theme } from '@/ui';

const NO_CATEGORIES = { HARASSMENT: 0, STALKING: 0, POOR_LIGHTING: 0, UNSAFE_CROWD: 0, OTHER: 0 };

function route(number: number, line: [number, number][]): RouteOption {
  return {
    number,
    distanceMeters: 1000 * number,
    durationSeconds: 700 * number,
    line,
    reports: { total: 0, verified: 0, includesDemo: false, byCategory: NO_CATEGORIES, dataLevel: 'NONE' },
  };
}

describe('route helpers', () => {
  it('checks the distance between start and destination before asking the server', () => {
    const dadar = { latitude: 19.018, longitude: 72.843 };
    expect(checkPoints(dadar, { latitude: 19.0182, longitude: 72.843 })).toMatch(/too close/);
    expect(checkPoints(dadar, { latitude: 19.027, longitude: 72.838 })).toBeNull();
    expect(checkPoints(dadar, { latitude: 19.2, longitude: 72.843 })).toBe('Pick a destination within 10 km to compare walking routes.');
    // About 1.1 km per 0.01 degree of latitude
    expect(metresBetween(dadar, { latitude: 19.028, longitude: 72.843 })).toBeCloseTo(1112, -1);
    expect(MAX_ROUTE_METERS).toBe(10_000);
  });

  it('formats distance and walking time', () => {
    expect(formatDistance(843)).toBe('840 m');
    expect(formatDistance(1563)).toBe('1.6 km');
    expect(formatDuration(20)).toBe('1 min');
    expect(formatDuration(1140)).toBe('19 min');
    expect(formatDuration(3900)).toBe('1 h 5 min');
    expect(formatDuration(7200)).toBe('2 h');
  });

  it('describes the reports near a route as plain counts', () => {
    expect(routeReportsText({ total: 0, verified: 0 })).toBe('No reports');
    expect(routeReportsText({ total: 1, verified: 1 })).toBe('1 report (1 verified)');
    expect(routeReportsText({ total: 4, verified: 0 })).toBe('4 reports (0 verified)');
    expect(reportedCategories({ ...NO_CATEGORIES, HARASSMENT: 1, POOR_LIGHTING: 3 })).toEqual([
      { key: 'POOR_LIGHTING', label: 'Poor lighting', count: 3 },
      { key: 'HARASSMENT', label: 'Harassment', count: 1 },
    ]);
  });

  it('never colours routes like traffic lights (green / amber / red)', () => {
    const trafficLight = [theme.colors.success, theme.colors.warning, theme.colors.danger, theme.colors.emergencyOrange];
    for (const color of ROUTE_COLORS) {
      expect(trafficLight).not.toContain(color);
    }
    expect(new Set(ROUTE_COLORS).size).toBe(ROUTE_COLORS.length);
  });

  it('draws the selected route last, so it is on top', () => {
    const routes = [route(1, [[72.84, 19.02], [72.85, 19.03]]), route(2, [[72.84, 19.02], [72.83, 19.03]])];
    const lines = routeFeatures(routes, 1);
    expect(lines.features.map((f) => f.properties?.number)).toEqual([2, 1]);
    expect(lines.features[1].properties).toMatchObject({ selected: true, color: ROUTE_COLORS[0] });
    expect(lines.features[0].geometry.coordinates).toEqual([[72.84, 19.02], [72.83, 19.03]]);
  });

  it('finds the area that shows every route', () => {
    const routes = [route(1, [[72.84, 19.02], [72.85, 19.03]]), route(2, [[72.83, 19.01], [72.845, 19.025]])];
    expect(boundsOf(routes)).toEqual([72.83, 19.01, 72.85, 19.03]);
    expect(boundsOf([])).toBeNull();
  });

  it("uses the server's explanation for route problems", () => {
    expect(routeErrorMessage(new ApiError('http', 503, 'Route service busy', 'The route service is busy right now.'))).toBe(
      'The route service is busy right now.',
    );
    expect(routeErrorMessage(new ApiError('http', 422, 'No walking route', 'No walking route was found.'))).toBe(
      'No walking route was found.',
    );
    expect(routeErrorMessage(new ApiError('http', 500))).toMatch(/Something went wrong on the server/);
    expect(routeErrorMessage(new ApiError('network'))).toMatch(/Can't reach the SafeHerAI server/);
  });
});
