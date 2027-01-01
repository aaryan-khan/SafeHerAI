import {
  estimateSecondsLeft,
  routeProgress,
  shouldSendPosition,
  simplifyLine,
  suggestedMinutes,
} from '@/journey/progress';

// A straight north-south route of about 2 km along longitude 72.84 (0.018 degrees of latitude ≈ 2 km).
const LINE: [number, number][] = [
  [72.84, 19.0],
  [72.84, 19.009],
  [72.84, 19.018],
];
const ROUTE = { line: LINE, distanceMeters: 2000, durationSeconds: 1200 }; // 10 minutes per km

describe('simplifyLine', () => {
  it('keeps short lines and rounds to 6 decimals', () => {
    expect(simplifyLine([[72.123456789, 19.987654321], [72.2, 19.1]])).toEqual([[72.123457, 19.987654], [72.2, 19.1]]);
  });
  it('keeps at most the limit, with the first and last point', () => {
    const long: [number, number][] = Array.from({ length: 3001 }, (_, i) => [72.8 + i * 1e-5, 19.0 + i * 1e-5]);
    const short = simplifyLine(long, 1000);
    expect(short).toHaveLength(1000);
    expect(short[0]).toEqual([72.8, 19.0]);
    expect(short[999]).toEqual([72.83, 19.03]);
  });
});

describe('routeProgress and estimateSecondsLeft', () => {
  it('measures what is left along the route', () => {
    const start = routeProgress(LINE, { latitude: 19.0, longitude: 72.84 })!;
    expect(start.remainingMeters).toBeGreaterThan(1990);
    expect(start.remainingMeters).toBeLessThan(2010);
    const middle = routeProgress(LINE, { latitude: 19.009, longitude: 72.8401 })!; // about 10 m east of the middle
    expect(middle.remainingMeters).toBeGreaterThan(990);
    expect(middle.remainingMeters).toBeLessThan(1010);
    expect(middle.offRouteMeters).toBeGreaterThan(5);
    expect(middle.offRouteMeters).toBeLessThan(15);
    expect(routeProgress(LINE, { latitude: 19.018, longitude: 72.84 })!.remainingMeters).toBeLessThan(1);
  });

  it("estimates time left at the route's own pace", () => {
    const seconds = estimateSecondsLeft(ROUTE, { latitude: 19.009, longitude: 72.84 })!;
    expect(seconds).toBeGreaterThan(590);
    expect(seconds).toBeLessThan(610); // about half of 20 minutes
  });

  it('gives no estimate without a route or position, or far from the route', () => {
    expect(estimateSecondsLeft(null, { latitude: 19.0, longitude: 72.84 })).toBeNull();
    expect(estimateSecondsLeft(ROUTE, null)).toBeNull();
    // About 1 km east of the route.
    expect(estimateSecondsLeft(ROUTE, { latitude: 19.009, longitude: 72.8495 })).toBeNull();
  });
});

describe('suggestedMinutes', () => {
  it("rounds the route's time up to 5 minutes and adds 10", () => {
    expect(suggestedMinutes(14 * 60)).toBe(25); // 14 -> 15 + 10
    expect(suggestedMinutes(15 * 60)).toBe(25);
    expect(suggestedMinutes(60)).toBe(15);
  });
  it("stays within the server's 5 to 240 minutes", () => {
    expect(suggestedMinutes(0)).toBe(10);
    expect(suggestedMinutes(5 * 3600)).toBe(240);
  });
});

describe('shouldSendPosition (every 60 s or 100 m, at most every 15 s)', () => {
  const here = { latitude: 19.0, longitude: 72.84 };
  const near = { latitude: 19.0003, longitude: 72.84 }; // about 33 m
  const far = { latitude: 19.0012, longitude: 72.84 }; // about 133 m
  it('sends the first position at once', () => {
    expect(shouldSendPosition(null, here, 0)).toBe(true);
  });
  it('sends after a minute even without moving', () => {
    expect(shouldSendPosition({ at: 0, position: here }, here, 59_000)).toBe(false);
    expect(shouldSendPosition({ at: 0, position: here }, here, 60_000)).toBe(true);
  });
  it('sends sooner after moving 100 m, but never within 15 s', () => {
    expect(shouldSendPosition({ at: 0, position: here }, near, 20_000)).toBe(false);
    expect(shouldSendPosition({ at: 0, position: here }, far, 20_000)).toBe(true);
    expect(shouldSendPosition({ at: 0, position: here }, far, 10_000)).toBe(false);
  });
});
