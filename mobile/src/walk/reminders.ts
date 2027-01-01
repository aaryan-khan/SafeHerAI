import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Walk } from '@/api/walks';

/**
 * Safe Journey reminders, scheduled ON THE PHONE (decision 3A: no Firebase, no outside service).
 * They are only reminders: Android may deliver them a little late to save battery, and they don't
 * arrive if the phone is off. The server's overdue check is what starts the SOS.
 */

const CHANNEL_ID = 'safe-walk';
const PREFIX = 'safe-walk-';

/** Notifications that arrive while the app is open still show as a banner, with sound. */
export function showNotificationsWhileOpen() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export type NotificationAccess = 'granted' | 'denied';

/**
 * Asks once for permission to show notifications (Android 13+ asks; older versions allow it).
 * On Android the channel must exist before the question can appear.
 */
export async function ensureNotificationPermission(): Promise<NotificationAccess> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Safe Journey reminders',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 400, 200, 400],
      });
    }
    let status = await Notifications.getPermissionsAsync();
    if (!status.granted && status.canAskAgain) {
      status = await Notifications.requestPermissionsAsync();
    }
    return status.granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

type Reminder = { key: string; at: number; title: string; body: string };

/** The three reminders for a walk. Exported so tests can check the wording and times. */
export function remindersFor(walk: Pick<Walk, 'expectedArrivalAt' | 'graceEndsAt' | 'testMode'>): Reminder[] {
  const arrival = Date.parse(walk.expectedArrivalAt);
  const graceEnds = Date.parse(walk.graceEndsAt);
  const sosWhat = walk.testMode ? 'SafeHerAI will start an SOS (test mode: nobody is alerted).' : 'SafeHerAI will start an SOS and alert your contacts.';
  return [
    {
      key: 'soon',
      at: arrival - 5 * 60_000,
      title: 'Safe Journey: 5 minutes left',
      body: "Nearly there? Check in when you arrive, or add more time.",
    },
    {
      key: 'due',
      at: arrival,
      title: 'Safe Journey: have you arrived?',
      body: `Open SafeHerAI and tap "I've arrived". If you don't, ${sosWhat}`,
    },
    {
      key: 'last',
      at: graceEnds - 2 * 60_000,
      title: 'Safe Journey: are you OK?',
      body: `In 2 minutes ${sosWhat} Check in now if you're safe.`,
    },
  ];
}

/** Replaces any earlier reminders with the ones for this walk. Reminders in the past are skipped. */
export async function scheduleWalkReminders(walk: Walk, now: number = Date.now()): Promise<number> {
  await cancelWalkReminders();
  let scheduled = 0;
  for (const reminder of remindersFor(walk)) {
    if (reminder.at <= now + 5_000) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: `${PREFIX}${reminder.key}`,
      content: { title: reminder.title, body: reminder.body, data: { url: '/walk' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(reminder.at), channelId: CHANNEL_ID },
    });
    scheduled += 1;
  }
  return scheduled;
}

export async function cancelWalkReminders(): Promise<void> {
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => n.identifier.startsWith(PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch {
    // Nothing scheduled, or notifications unavailable: nothing to cancel.
  }
}
