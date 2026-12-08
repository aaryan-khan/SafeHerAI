import { areaSummaryPath, circlePolygon, dataLevelText, radiusLabel, reportsLabel, trendText } from '@/api/areas';
import { createApiClient, type TokenStore } from '@/api/client';

describe('area summary helpers', () => {
  it('labels radii and counts', () => {
    expect(radiusLabel(250)).toBe('250 m');
    expect(radiusLabel(1000)).toBe('1 km');
    expect(reportsLabel(1)).toBe('1 report');
    expect(reportsLabel(0)).toBe('0 reports');
  });

  it('builds the request path', () => {
    expect(areaSummaryPath(19.0181234, 72.8429, 500)).toBe('/api/v1/areas/summary?lat=19.01812&lon=72.84290&radius=500');
  });

  it('never calls an area safe, even with no reports', () => {
    const none = dataLevelText({ dataLevel: 'NONE', total: 0, windowDays: 90 });
    expect(none).toContain('does not mean nothing happened');
    expect(none.toLowerCase()).not.toMatch(/\bsafe\b/);
    expect(dataLevelText({ dataLevel: 'LIMITED', total: 3, windowDays: 90 })).toBe('Only 3 reports: too few to show a pattern.');
    expect(dataLevelText({ dataLevel: 'SOME', total: 7, windowDays: 90 })).toBe('Based on 7 reports from the community.');
  });

  it('compares with the period before using plain numbers', () => {
    expect(trendText({ total: 3, previousTotal: 1, windowDays: 90 })).toBe('90 days before that: 1 report.');
    expect(trendText({ total: 2, previousTotal: 2, windowDays: 90 })).toBe('90 days before that: 2 reports (the same number).');
  });

  it('draws a closed circle of the right size', () => {
    const center: [number, number] = [72.8429, 19.0181];
    const ring = circlePolygon(center, 500).geometry.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]); // closed
    // Every point is about 500 m from the centre (simple distance formula, accurate at this size).
    for (const [lon, lat] of ring) {
      const dy = (lat - center[1]) * 111_320;
      const dx = (lon - center[0]) * 111_320 * Math.cos((center[1] * Math.PI) / 180);
      expect(Math.hypot(dx, dy)).toBeCloseTo(500, 0);
    }
  });
});

describe('api client: area summary', () => {
  it('asks for the summary with the access token', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const store: TokenStore = { getRefreshToken: async () => 'r', setRefreshToken: async () => {}, clear: async () => {} };
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = url.includes('/auth/refresh')
        ? { tokenType: 'Bearer', accessToken: 'a', expiresIn: 900, refreshToken: 'r2', user: {} }
        : { total: 3 };
      return { ok: true, status: 200, text: async () => JSON.stringify(body) } as Response;
    }) as unknown as typeof fetch;
    const api = createApiClient({ baseUrl: 'http://s', tokenStore: store, fetchImpl });

    await expect(api.areaSummary(19.018, 72.843, 1000)).resolves.toEqual({ total: 3 });
    const last = calls[calls.length - 1];
    expect(last.url).toBe('http://s/api/v1/areas/summary?lat=19.01800&lon=72.84300&radius=1000');
    expect((last.init.headers as Record<string, string>).Authorization).toBe('Bearer a');
  });
});
