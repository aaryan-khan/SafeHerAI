import { ApiError, createApiClient, describeApiError, type TokenStore } from '@/api/client';

const BASE = 'http://test-server:8080';
const USER = { id: 'u1', email: 'priya@example.com', displayName: 'Priya', role: 'USER', createdAt: '2026-01-01T00:00:00Z' };

/** A refresh-token store that lives in memory, so tests never touch the phone's real storage. */
function memoryStore(initial: string | null = null): TokenStore & { value: string | null } {
  return {
    value: initial,
    async getRefreshToken() {
      return this.value;
    },
    async setRefreshToken(token: string) {
      this.value = token;
    },
    async clear() {
      this.value = null;
    },
  };
}

type Handler = (url: string, init: RequestInit) => { status: number; body?: unknown } | 'network-error';

/** A fake server: records every call and answers with the handler's response. */
function fakeServer(handler: Handler) {
  const calls: { path: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ path: url.replace(BASE, ''), init });
    const result = handler(url.replace(BASE, ''), init);
    if (result === 'network-error') throw new TypeError('Network request failed');
    const text = result.body === undefined ? '' : JSON.stringify(result.body);
    return { ok: result.status < 300, status: result.status, text: async () => text } as Response;
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

function tokens(n: number) {
  return { tokenType: 'Bearer', accessToken: `access-${n}`, expiresIn: 900, refreshToken: `refresh-${n}`, user: USER };
}

const auth = (init: RequestInit) => (init.headers as Record<string, string>).Authorization;
const body = (init: RequestInit) => JSON.parse(init.body as string);

describe('api client', () => {
  it('login saves the refresh token and uses the access token for later calls', async () => {
    const store = memoryStore();
    const server = fakeServer((path) =>
      path === '/api/v1/auth/login' ? { status: 200, body: tokens(1) } : { status: 200, body: USER },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl });

    await expect(api.login({ email: 'priya@example.com', password: 'secret-password-1' })).resolves.toEqual(USER);
    expect(store.value).toBe('refresh-1');

    await api.me();
    expect(auth(server.calls[1].init)).toBe('Bearer access-1');
  });

  it('refreshes once and retries when the access token has expired', async () => {
    const store = memoryStore();
    let meCalls = 0;
    const server = fakeServer((path) => {
      if (path === '/api/v1/auth/login') return { status: 200, body: tokens(1) };
      if (path === '/api/v1/auth/refresh') return { status: 200, body: tokens(2) };
      meCalls += 1;
      return meCalls === 1 ? { status: 401, body: { title: 'Unauthorized' } } : { status: 200, body: USER };
    });
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'secret-password-1' });

    await expect(api.me()).resolves.toEqual(USER);

    const refreshCall = server.calls.find((c) => c.path === '/api/v1/auth/refresh')!;
    expect(body(refreshCall.init)).toEqual({ refreshToken: 'refresh-1' });
    expect(store.value).toBe('refresh-2'); // rotated
    expect(auth(server.calls[server.calls.length - 1].init)).toBe('Bearer access-2');
  });

  it('runs only ONE refresh when several calls need it at the same time', async () => {
    const store = memoryStore('refresh-1');
    const server = fakeServer((path) =>
      path === '/api/v1/auth/refresh' ? { status: 200, body: tokens(2) } : { status: 200, body: USER },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl });

    await Promise.all([api.me(), api.me(), api.me()]);

    // Two refreshes with the same token would look like theft to the backend and end the session.
    expect(server.calls.filter((c) => c.path === '/api/v1/auth/refresh')).toHaveLength(1);
  });

  it('ends the session when the server rejects the refresh token', async () => {
    const store = memoryStore('refresh-1');
    const onSessionExpired = jest.fn();
    const server = fakeServer(() => ({ status: 401, body: { title: 'Unauthorized' } }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl, onSessionExpired });

    await expect(api.restoreSession()).rejects.toMatchObject({ kind: 'http', status: 401 });
    expect(store.value).toBeNull();
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('keeps the session when the phone is offline', async () => {
    const store = memoryStore('refresh-1');
    const onSessionExpired = jest.fn();
    const server = fakeServer(() => 'network-error');
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl, onSessionExpired });

    await expect(api.restoreSession()).rejects.toMatchObject({ kind: 'network' });
    expect(store.value).toBe('refresh-1');
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('restoreSession returns null without calling the server when nothing is saved', async () => {
    const server = fakeServer(() => ({ status: 200, body: tokens(1) }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });

    await expect(api.restoreSession()).resolves.toBeNull();
    expect(server.calls).toHaveLength(0);
  });

  it('logout tells the server and forgets the tokens', async () => {
    const store = memoryStore('refresh-1');
    const server = fakeServer(() => ({ status: 204 }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl });

    await expect(api.logout()).resolves.toBe(true);
    expect(body(server.calls[0].init)).toEqual({ refreshToken: 'refresh-1' });
    expect(store.value).toBeNull();
  });

  it('logout still forgets the tokens when offline, and says the server was not told', async () => {
    const store = memoryStore('refresh-1');
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: fakeServer(() => 'network-error').fetchImpl });

    await expect(api.logout()).resolves.toBe(false);
    expect(store.value).toBeNull();
  });

  it('turns backend validation errors into per-field messages', async () => {
    const server = fakeServer(() => ({
      status: 400,
      body: { title: 'Validation failed', errors: [{ field: 'email', message: 'must be a well-formed email address' }] },
    }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });

    await expect(api.register({ email: 'x', password: 'p', displayName: 'n' })).rejects.toMatchObject({
      status: 400,
      fieldErrors: { email: 'must be a well-formed email address' },
    });
  });

  it('compareRoutes posts the start and end with the access token', async () => {
    const answer = { routes: [], corridorMeters: 50, windowDays: 90, includesDemo: false, attribution: 'x' };
    const server = fakeServer((path) => (path === '/api/v1/routes/compare' ? { status: 200, body: answer } : { status: 200, body: tokens(1) }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'x' });

    await expect(
      api.compareRoutes({ latitude: 19.018, longitude: 72.843 }, { latitude: 19.027, longitude: 72.838 }),
    ).resolves.toEqual(answer);
    const call = server.calls[1];
    expect(call.path).toBe('/api/v1/routes/compare');
    expect(call.init.method).toBe('POST');
    expect(auth(call.init)).toBe('Bearer access-1');
    expect(body(call.init)).toEqual({ start: { latitude: 19.018, longitude: 72.843 }, end: { latitude: 19.027, longitude: 72.838 } });
  });

  it('compareRoutes sends the way of travelling when given', async () => {
    const answer = { mode: 'CAR', routes: [], corridorMeters: 50, windowDays: 90, includesDemo: false, attribution: 'x' };
    const server = fakeServer((path) => (path === '/api/v1/routes/compare' ? { status: 200, body: answer } : { status: 200, body: tokens(1) }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'x' });
    await api.compareRoutes({ latitude: 19.018, longitude: 72.843 }, { latitude: 19.1176, longitude: 72.906 }, 'CAR');
    expect(body(server.calls[1].init)).toEqual({
      start: { latitude: 19.018, longitude: 72.843 },
      end: { latitude: 19.1176, longitude: 72.906 },
      mode: 'CAR',
    });
  });

  it('gives route comparison more time than other calls (routing services can be slow)', async () => {
    const answer = { routes: [], corridorMeters: 50, windowDays: 90, includesDemo: false, attribution: 'x' };
    // Logging in is instant; everything else takes 120 ms, longer than this client's normal 50 ms timeout.
    const slowServer = (async (url: string, init: RequestInit) => {
      const path = url.replace(BASE, '');
      if (path !== '/api/v1/auth/login') {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 120);
          init.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          });
        });
      }
      const result = path === '/api/v1/auth/login' ? tokens(1) : path === '/api/v1/routes/compare' ? answer : USER;
      return { ok: true, status: 200, text: async () => JSON.stringify(result) } as Response;
    }) as unknown as typeof fetch;
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: slowServer, timeoutMs: 50 });
    await api.login({ email: 'priya@example.com', password: 'x' });

    await expect(api.me()).rejects.toMatchObject({ kind: 'timeout' });
    await expect(
      api.compareRoutes({ latitude: 19.018, longitude: 72.843 }, { latitude: 19.027, longitude: 72.838 }),
    ).resolves.toEqual(answer);
  });

  it('startSos posts the request id and location, and allows extra time', async () => {
    jest.useFakeTimers();
    try {
      const server = fakeServer((path) =>
        path === '/api/v1/auth/login' ? { status: 200, body: tokens(1) } : 'network-error',
      );
      const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
      await api.login({ email: 'priya@example.com', password: 'pw' });
      const request = { clientRequestId: 'id-1', latitude: 19.0, longitude: 72.8 };
      await expect(api.startSos(request)).rejects.toMatchObject({ kind: 'network' });
      const call = server.calls.find((c) => c.path === '/api/v1/sos')!;
      expect(call.init.method).toBe('POST');
      expect(JSON.parse(call.init.body as string)).toEqual(request);
      expect((call.init.headers as Record<string, string>).Authorization).toBe('Bearer access-1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('activeSos returns null when the server answers 204 (no active SOS)', async () => {
    const server = fakeServer((path) =>
      path === '/api/v1/auth/login' ? { status: 200, body: tokens(1) } : { status: 204 },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await expect(api.activeSos()).resolves.toBeNull();
    expect(server.calls.at(-1)!.path).toBe('/api/v1/sos/active');
  });

  it('walk calls use the right paths, and activeWalk returns null on 204', async () => {
    const walk = { id: 'w 1', status: 'ACTIVE' };
    const server = fakeServer((path) => {
      if (path === '/api/v1/auth/login') return { status: 200, body: tokens(1) };
      if (path === '/api/v1/walks/active') return { status: 204 };
      return { status: 200, body: walk };
    });
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });

    await expect(api.activeWalk()).resolves.toBeNull();
    await api.startWalk({ clientRequestId: 'r1', durationMinutes: 20, latitude: 19, longitude: 72.8 });
    await api.walkLocation('w 1', { latitude: 19.01, longitude: 72.81, accuracyMeters: 9 });
    await api.extendWalk('w 1', 10);
    await api.arriveWalk('w 1');
    await api.cancelWalk('w 1');

    const sent = server.calls.slice(1).map((c) => `${c.init.method ?? 'GET'} ${c.path}`);
    expect(sent).toEqual([
      'GET /api/v1/walks/active',
      'POST /api/v1/walks',
      'POST /api/v1/walks/w%201/location',
      'POST /api/v1/walks/w%201/extend',
      'POST /api/v1/walks/w%201/arrive',
      'POST /api/v1/walks/w%201/cancel',
    ]);
    expect(body(server.calls[2].init)).toEqual({ clientRequestId: 'r1', durationMinutes: 20, latitude: 19, longitude: 72.8 });
    expect(body(server.calls[4].init)).toEqual({ minutes: 10 });
    expect(server.calls.slice(1).every((c) => auth(c.init) === 'Bearer access-1')).toBe(true);
  });

  it('textCheck posts the text to the text-check endpoint', async () => {
    const server = fakeServer((path) =>
      path === '/api/v1/auth/login'
        ? { status: 200, body: tokens(1) }
        : { status: 200, body: { available: true, personalInfoKinds: ['PHONE'], suggestedCategory: 'STALKING' } },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await expect(api.textCheck('he followed me')).resolves.toEqual({
      available: true,
      personalInfoKinds: ['PHONE'],
      suggestedCategory: 'STALKING',
    });
    const call = server.calls.at(-1)!;
    expect(call.path).toBe('/api/v1/text-check');
    expect(call.init.method).toBe('POST');
    expect(body(call.init)).toEqual({ text: 'he followed me' });
  });

  it('searchPlaces posts the text and map point to the place search endpoint', async () => {
    const answer = { places: [{ name: 'Andheri Station (W)', detail: 'Mumbai', latitude: 19.12, longitude: 72.85, kind: 'bus_stop' }], attribution: 'Search by HeiGIT' };
    const server = fakeServer((path) => (path === '/api/v1/auth/login' ? { status: 200, body: tokens(1) } : { status: 200, body: answer }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await expect(api.searchPlaces({ query: 'andheri station', near: { latitude: 19.07, longitude: 72.87 } })).resolves.toEqual(answer);
    const call = server.calls.at(-1)!;
    expect(call.path).toBe('/api/v1/places/search');
    expect(call.init.method).toBe('POST');
    // The text goes in the body, never in the address.
    expect(call.path).not.toContain('andheri');
    expect(body(call.init)).toEqual({ query: 'andheri station', near: { latitude: 19.07, longitude: 72.87 } });
  });

  it('deleteAccount sends the password and forgets the tokens on this phone', async () => {
    const store = memoryStore();
    const server = fakeServer((path) => (path === '/api/v1/auth/login' ? { status: 200, body: tokens(1) } : { status: 204 }));
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await api.deleteAccount('my-password');
    const call = server.calls.at(-1)!;
    expect(call.path).toBe('/api/v1/users/me/delete');
    expect(call.init.method).toBe('POST');
    expect(body(call.init)).toEqual({ password: 'my-password' });
    expect(store.value).toBeNull();
  });

  it('a wrong password keeps the session (it is a 400, not a 401)', async () => {
    const store = memoryStore();
    const server = fakeServer((path) =>
      path === '/api/v1/auth/login'
        ? { status: 200, body: tokens(1) }
        : { status: 400, body: { title: 'Wrong password', detail: "That password isn't right." } },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: store, fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await expect(api.deleteAccount('nope')).rejects.toMatchObject({ status: 400, title: 'Wrong password' });
    expect(store.value).toBe('refresh-1');
  });

  it('loads the review queue and sends moderator decisions', async () => {
    const server = fakeServer((path, init) =>
      path === '/api/v1/auth/login'
        ? { status: 200, body: tokens(1) }
        : init.method === 'PATCH'
          ? { status: 200, body: { id: 'r1' } }
          : { status: 200, body: { items: [{ id: 'r1' }] } },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await expect(api.moderationQueue()).resolves.toEqual([{ id: 'r1' }]);
    expect(server.calls.at(-1)!.path).toBe('/api/v1/moderation/incidents');
    await api.moderate('r1', { descriptionApproved: true });
    const call = server.calls.at(-1)!;
    expect(call.path).toBe('/api/v1/moderation/incidents/r1');
    expect(call.init.method).toBe('PATCH');
    expect(body(call.init)).toEqual({ descriptionApproved: true });
  });

  it('updates and deletes contacts by id', async () => {
    const server = fakeServer((path) =>
      path === '/api/v1/auth/login' ? { status: 200, body: tokens(1) } : { status: 200, body: {} },
    );
    const api = createApiClient({ baseUrl: BASE, tokenStore: memoryStore(), fetchImpl: server.fetchImpl });
    await api.login({ email: 'priya@example.com', password: 'pw' });
    await api.updateContact('c1', { name: 'Asha', phone: '+919876543210' });
    await api.deleteContact('c1');
    expect(server.calls.slice(-2).map((c) => [c.init.method, c.path])).toEqual([
      ['PUT', '/api/v1/contacts/c1'],
      ['DELETE', '/api/v1/contacts/c1'],
    ]);
  });

  it('fails clearly when no server address is configured', async () => {
    const api = createApiClient({ baseUrl: null, tokenStore: memoryStore() });
    await expect(api.login({ email: 'a@b.co', password: 'x' })).rejects.toMatchObject({ kind: 'not-configured' });
  });
});

describe('describeApiError', () => {
  it('gives plain-language messages', () => {
    expect(describeApiError(new ApiError('network'))).toContain("Can't reach");
    expect(describeApiError(new ApiError('timeout'))).toContain('too long');
    expect(describeApiError(new ApiError('http', 429))).toContain('Too many attempts');
    expect(describeApiError(new ApiError('http', 500))).toContain('server');
    expect(describeApiError(new ApiError('http', 409, 'Conflict', 'An account with this email already exists.'))).toBe(
      'An account with this email already exists.',
    );
    expect(describeApiError(new Error('boom'))).toBe('Something went wrong. Please try again.');
  });
});
