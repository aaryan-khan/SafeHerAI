import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Linking } from 'react-native';
import { ApiError } from '@/api/client';
import type { SosEvent } from '@/api/safety';
import { useAuth } from '@/auth/AuthContext';
import SosScreen from '@/app/sos';
import { locateForSos } from '@/sos/locateForSos';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(),
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/sos/locateForSos', () => ({ locateForSos: jest.fn() }));

const USER = { id: 'u1', email: 'p@example.com', displayName: 'Priya', role: 'USER', createdAt: '2026-01-01T00:00:00Z' };

function event(overrides: Partial<SosEvent> = {}): SosEvent {
  return {
    id: 'sos-1',
    status: 'ACTIVE',
    startedAt: '2026-12-10T10:00:00Z',
    resolvedAt: null,
    latitude: 19.018,
    longitude: 72.843,
    accuracyMeters: 12,
    testMode: true,
    alerts: [{ contactName: 'Asha', phoneLast4: '3210', channel: 'SMS', status: 'NOT_SENT_DRY_RUN' }],
    ...overrides,
  };
}

function withServer(overrides: Record<string, unknown> = {}) {
  const auth = {
    state: { status: 'signedIn', user: USER },
    startSos: jest.fn().mockResolvedValue(event()),
    resolveSos: jest.fn().mockResolvedValue(event({ status: 'RESOLVED' })),
    activeSos: jest.fn().mockResolvedValue(event()),
    contacts: jest.fn().mockResolvedValue({ items: [{ id: 'c1', name: 'Asha', phone: '+919876543210', createdAt: '' }], max: 5 }),
    ...overrides,
  };
  (useAuth as jest.Mock).mockReturnValue(auth);
  return auth;
}

/** Lets the 3-second countdown (and the location wait after it) run. */
async function finishCountdown() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });
  }
  await act(async () => {
    jest.advanceTimersByTime(2_500);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  (locateForSos as jest.Mock).mockResolvedValue({ latitude: 19.018, longitude: 72.843, accuracyMeters: 12 });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
});

describe('SosScreen', () => {
  it('counts down from 3 and Cancel stops everything', async () => {
    const auth = withServer();
    await render(<SosScreen />);
    expect(screen.getByLabelText('3 seconds')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel SOS' }));
    expect(router.back).toHaveBeenCalled();
    await finishCountdown();
    expect(auth.startSos).not.toHaveBeenCalled();
  });

  it('starts SOS after 3 seconds, with the location, and says plainly that nothing was sent', async () => {
    const auth = withServer();
    await render(<SosScreen />);
    await finishCountdown();

    expect(auth.startSos).toHaveBeenCalledTimes(1);
    const request = auth.startSos.mock.calls[0][0];
    expect(request).toMatchObject({ latitude: 19.018, longitude: 72.843, accuracyMeters: 12 });
    expect(request.clientRequestId).toMatch(/^[0-9a-f-]{36}$/);

    expect(await screen.findByText('SOS active')).toBeOnTheScreen();
    expect(screen.getByText(/No messages were sent to your contacts/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Not sent (test mode)')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Sent')).toBeNull();
  });

  it('starts without a location when none is available', async () => {
    (locateForSos as jest.Mock).mockResolvedValue(null);
    const auth = withServer({ startSos: jest.fn().mockResolvedValue(event({ latitude: null, longitude: null, accuracyMeters: null })) });
    await render(<SosScreen />);
    await finishCountdown();

    expect(auth.startSos.mock.calls[0][0]).not.toHaveProperty('latitude');
    expect(await screen.findByText(/without a location/)).toBeOnTheScreen();
  });

  it('Call 112 only opens the dialer, and texting opens the SMS app with the contacts and a map link', async () => {
    withServer();
    await render(<SosScreen />);
    await finishCountdown();
    await screen.findByText('SOS active');

    await fireEvent.press(screen.getByRole('button', { name: 'Call 112' }));
    expect(Linking.openURL).toHaveBeenLastCalledWith('tel:112');

    await fireEvent.press(screen.getByRole('button', { name: 'Text my contacts (1)' }));
    const url = (Linking.openURL as jest.Mock).mock.calls.at(-1)[0] as string;
    expect(url.startsWith('sms:+919876543210?body=')).toBe(true);
    expect(decodeURIComponent(url)).toContain('SOS from Priya');
    expect(decodeURIComponent(url)).toContain('openstreetmap.org/?mlat=19.01800&mlon=72.84300');
  });

  it('if the server cannot be reached, says the SOS was not recorded, keeps 112 available, and retries with the same id', async () => {
    const auth = withServer({ startSos: jest.fn().mockRejectedValueOnce(new ApiError('network')).mockResolvedValue(event()) });
    await render(<SosScreen />);
    await finishCountdown();

    expect(await screen.findByText('SOS not recorded')).toBeOnTheScreen();
    expect(screen.getByText(/Your SOS was not recorded/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Call 112' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await act(async () => {
      jest.advanceTimersByTime(2_500);
    });
    expect(auth.startSos).toHaveBeenCalledTimes(2);
    expect(auth.startSos.mock.calls[1][0].clientRequestId).toBe(auth.startSos.mock.calls[0][0].clientRequestId);
    expect(await screen.findByText('SOS active')).toBeOnTheScreen();
  });

  it("ends the SOS only after the user confirms I'm safe", async () => {
    const auth = withServer();
    await render(<SosScreen />);
    await finishCountdown();
    await screen.findByText('SOS active');

    await fireEvent.press(screen.getByRole('button', { name: "I'm safe" }));
    expect(auth.resolveSos).not.toHaveBeenCalled();
    const [, , buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    await act(async () => buttons.find((b: { text: string }) => b.text === "I'm safe").onPress());

    expect(auth.resolveSos).toHaveBeenCalledWith('sos-1');
    expect(await screen.findByText("Glad you're safe")).toBeOnTheScreen();
  });

  it('opens an SOS that is already active without a new countdown', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ view: '1' });
    const auth = withServer();
    await render(<SosScreen />);

    expect(await screen.findByText('SOS active')).toBeOnTheScreen();
    expect(screen.queryByLabelText('3 seconds')).toBeNull();
    await finishCountdown();
    expect(auth.startSos).not.toHaveBeenCalled();
  });
});
