import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Alert, AppState } from 'react-native';
import { ApiError } from '@/api/client';
import type { Walk } from '@/api/walks';
import { useAuth } from '@/auth/AuthContext';
import WalkScreen from '@/app/walk';
import { locateOnce } from '@/map/locate';
import { locateForSos } from '@/sos/locateForSos';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/map/locate', () => ({ locateOnce: jest.fn() }));
jest.mock('@/sos/locateForSos', () => ({ locateForSos: jest.fn() }));

const N = Notifications as jest.Mocked<typeof Notifications>;
const NOW = Date.parse('2026-12-10T12:00:00Z');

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
    ...overrides,
  };
  (useAuth as jest.Mock).mockReturnValue(auth);
  return auth;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  (locateOnce as jest.Mock).mockResolvedValue({ ok: true, latitude: 19.018, longitude: 72.843, accuracy: 12 });
  (locateForSos as jest.Mock).mockResolvedValue({ latitude: 19.02, longitude: 72.84, accuracyMeters: 9 });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});
afterEach(() => jest.useRealTimers());

describe('WalkScreen: starting', () => {
  it('starts a walk of the chosen length with the current location, and schedules reminders', async () => {
    const auth = withServer();
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: '30 minutes' }));
    await fireEvent.press(screen.getByRole('button', { name: /Start a 30-minute walk/ }));

    expect(auth.startWalk).toHaveBeenCalledWith(
      expect.objectContaining({ durationMinutes: 30, latitude: 19.018, longitude: 72.843, accuracyMeters: 12 }),
    );
    expect(auth.startWalk.mock.calls[0][0].clientRequestId).toEqual(expect.any(String));
    expect(N.scheduleNotificationAsync).toHaveBeenCalled();
    expect(await screen.findByText('Time left')).toBeOnTheScreen();
    expect(screen.getByText('20:00')).toBeOnTheScreen();
  });

  it('says honestly that it is in test mode before starting', async () => {
    withServer();
    await render(<WalkScreen />);
    expect(await screen.findByText(/If an SOS starts, nobody receives a message/)).toBeOnTheScreen();
    expect(screen.getByText(/never tracked in the background/)).toBeOnTheScreen();
  });

  it('still starts the walk when notifications are refused, and says there will be no reminders', async () => {
    const auth = withServer();
    N.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false } as never);
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: /Start a 20-minute walk/ }));

    expect(auth.startWalk).toHaveBeenCalled();
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(await screen.findByText(/Notifications are off, so you won't get reminders/)).toBeOnTheScreen();
  });

  it('shows the error and stays on setup if the server cannot start it', async () => {
    withServer({ startWalk: jest.fn().mockRejectedValue(new ApiError('network')) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: /Start a 20-minute walk/ }));
    expect(await screen.findByText(/internet connection/i)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /Start a 20-minute walk/ })).toBeOnTheScreen();
  });
});

describe('WalkScreen: during a walk', () => {
  it('shares the location while open, and counts down', async () => {
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    expect(await screen.findByText('20:00')).toBeOnTheScreen();
    expect(auth.walkLocation).toHaveBeenCalledWith('w1', { latitude: 19.02, longitude: 72.84, accuracyMeters: 9 });

    await act(async () => {
      jest.advanceTimersByTime(65_000);
    });
    expect(screen.getByText('18:55')).toBeOnTheScreen();
    expect(auth.walkLocation).toHaveBeenCalledTimes(2); // once a minute
  });

  it('does not send the location while the app is in the background', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await screen.findByText('20:00');
    expect(auth.walkLocation).not.toHaveBeenCalled();
  });

  it('asks to check in once overdue, with the SOS countdown', async () => {
    withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    jest.setSystemTime(NOW + 22 * 60_000);
    await render(<WalkScreen />);
    expect(await screen.findByText('SOS starts in')).toBeOnTheScreen();
    expect(screen.getByText('8:00')).toBeOnTheScreen();
    expect(screen.getByText('Check in now')).toBeOnTheScreen();
  });

  it("\"I've arrived\" ends the walk and cancels the reminders", async () => {
    N.getAllScheduledNotificationsAsync.mockResolvedValue([{ identifier: 'safe-walk-due' }] as never);
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: "I've arrived safely" }));
    expect(auth.arriveWalk).toHaveBeenCalledWith('w1');
    expect(await screen.findByText('Glad you made it')).toBeOnTheScreen();
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith('safe-walk-due');
  });

  it('adds time and moves the reminders', async () => {
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: '+10 min' }));
    expect(auth.extendWalk).toHaveBeenCalledWith('w1', 10);
    expect(N.scheduleNotificationAsync).toHaveBeenCalled();
    expect(await screen.findByText('30:00')).toBeOnTheScreen();
  });

  it('ends the walk only after confirming', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    const auth = withServer({ activeWalk: jest.fn().mockResolvedValue(walk()) });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'End walk without arriving' }));
    expect(auth.cancelWalk).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2]!;
    await act(async () => {
      buttons.find((b) => b.text === 'End walk')!.onPress!();
    });
    expect(auth.cancelWalk).toHaveBeenCalledWith('w1');
    expect(await screen.findByText('Safe Walk ended')).toBeOnTheScreen();
  });

  it('shows when the server has started an SOS, in test mode, and opens it', async () => {
    const escalated = walk({ status: 'ESCALATED', sosEventId: 'sos-1' });
    const activeWalk = jest.fn().mockResolvedValueOnce(walk()).mockResolvedValue(null);
    // Re-reading finds no active walk; the screen then shows how it ended.
    withServer({ activeWalk, walkLocation: jest.fn().mockResolvedValue(escalated) });
    await render(<WalkScreen />);
    expect(await screen.findByText('SOS started')).toBeOnTheScreen();
    expect(screen.getByText(/Nobody was alerted/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Open the SOS' }));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/sos', params: { view: '1' } });
  });
});

describe('WalkScreen: loading', () => {
  it('offers to try again when the walk cannot be loaded', async () => {
    const activeWalk = jest.fn().mockRejectedValueOnce(new ApiError('network')).mockResolvedValue(null);
    withServer({ activeWalk });
    await render(<WalkScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /Start a 20-minute walk/ })).toBeOnTheScreen();
  });

  it('always shows that Safe Walk is not an emergency service', async () => {
    withServer();
    await render(<WalkScreen />);
    expect(await screen.findByText(/In an emergency in India, call 112/)).toBeOnTheScreen();
  });
});
