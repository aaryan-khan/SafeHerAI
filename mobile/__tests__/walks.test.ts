import * as Notifications from 'expo-notifications';
import { DURATION_CHOICES, formatCountdown, walkTiming } from '@/api/walks';
import { cancelWalkReminders, ensureNotificationPermission, remindersFor, scheduleWalkReminders } from '@/walk/reminders';

const N = Notifications as jest.Mocked<typeof Notifications>;
const T0 = Date.parse('2026-12-10T12:00:00Z');
const walk = (overrides = {}) =>
  ({
    id: 'w1',
    status: 'ACTIVE',
    startedAt: new Date(T0).toISOString(),
    expectedArrivalAt: new Date(T0 + 20 * 60_000).toISOString(),
    graceEndsAt: new Date(T0 + 30 * 60_000).toISOString(),
    endedAt: null,
    destinationLatitude: null,
    destinationLongitude: null,
    lastLocationAt: null,
    sosEventId: null,
    testMode: true,
    ...overrides,
  }) as const;

beforeEach(() => jest.clearAllMocks());

describe('walk helpers', () => {
  it('only offers walk lengths the server accepts (5 to 240 minutes)', () => {
    expect(DURATION_CHOICES.every((m) => m >= 5 && m <= 240)).toBe(true);
  });

  it('knows whether a walk is on time, overdue or past the grace period', () => {
    const w = walk();
    expect(walkTiming(w, T0 + 19 * 60_000)).toBe('onTime');
    expect(walkTiming(w, T0 + 20 * 60_000)).toBe('overdue');
    expect(walkTiming(w, T0 + 29 * 60_000)).toBe('overdue');
    expect(walkTiming(w, T0 + 30 * 60_000)).toBe('late');
  });

  it('formats a countdown and never shows a negative time', () => {
    expect(formatCountdown(65_000)).toBe('1:05');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
    expect(formatCountdown(-5_000)).toBe('0:00');
  });
});

describe('Safe Walk reminders', () => {
  it('reminds 5 minutes before, at arrival, and 2 minutes before the SOS', () => {
    const [soon, due, last] = remindersFor(walk());
    expect(soon.at).toBe(T0 + 15 * 60_000);
    expect(due.at).toBe(T0 + 20 * 60_000);
    expect(last.at).toBe(T0 + 28 * 60_000);
  });

  it('in test mode, never claims that contacts will be alerted', () => {
    const text = remindersFor(walk({ testMode: true }))
      .map((r) => `${r.title} ${r.body}`)
      .join(' ');
    expect(text).toMatch(/test mode: nobody is alerted/);
    expect(text).not.toMatch(/alert your contacts/);
  });

  it('schedules future reminders only, replacing earlier ones', async () => {
    N.getAllScheduledNotificationsAsync.mockResolvedValueOnce([
      { identifier: 'safe-walk-due' },
      { identifier: 'something-else' },
    ] as never);
    // 16 minutes in: the "5 minutes left" reminder is already in the past.
    const count = await scheduleWalkReminders(walk() as never, T0 + 16 * 60_000);
    expect(count).toBe(2);
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith('safe-walk-due');
    expect(N.cancelScheduledNotificationAsync).not.toHaveBeenCalledWith('something-else');
    const ids = N.scheduleNotificationAsync.mock.calls.map(([req]) => req.identifier);
    expect(ids).toEqual(['safe-walk-due', 'safe-walk-last']);
  });

  it('cancels only Safe Walk reminders', async () => {
    N.getAllScheduledNotificationsAsync.mockResolvedValueOnce([
      { identifier: 'safe-walk-soon' },
      { identifier: 'other' },
    ] as never);
    await cancelWalkReminders();
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith('safe-walk-soon');
  });

  it('asks for notification permission only if it can, and reports a refusal', async () => {
    N.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true } as never);
    N.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false } as never);
    await expect(ensureNotificationPermission()).resolves.toBe('denied');

    N.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false } as never);
    await expect(ensureNotificationPermission()).resolves.toBe('denied');
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });
});
