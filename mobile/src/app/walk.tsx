import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { describeApiError } from '@/api/client';
import { newRequestId } from '@/api/safety';
import {
  DURATION_CHOICES,
  EXTEND_CHOICES,
  LOCATION_EVERY_MS,
  REFRESH_EVERY_MS,
  clockTime,
  formatCountdown,
  walkTiming,
  type Walk,
} from '@/api/walks';
import { useAuth } from '@/auth/AuthContext';
import { locateOnce } from '@/map/locate';
import { SosHoldButton } from '@/sos/SosHoldButton';
import { locateForSos } from '@/sos/locateForSos';
import { cancelWalkReminders, ensureNotificationPermission, scheduleWalkReminders } from '@/walk/reminders';
import { BackButton, Banner, Button, Card, Icon, Screen, Skeleton, StatusPill, Text, theme } from '@/ui';

/**
 * loading - checking whether a walk is already active
 * setup   - choose how long the walk takes
 * active  - the walk is running
 * ended   - arrived, cancelled, or the server started an SOS (escalated)
 */
type Phase =
  | { kind: 'loading' }
  | { kind: 'setup' }
  | { kind: 'active'; walk: Walk }
  | { kind: 'ended'; walk: Walk }
  | { kind: 'loadError'; message: string };

export default function WalkScreen() {
  const { startWalk, activeWalk, walkLocation, extendWalk, arriveWalk, cancelWalk, contacts } = useAuth();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [minutes, setMinutes] = useState<number>(20);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [contactCount, setContactCount] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const requestId = useRef(newRequestId());

  const load = useCallback(async () => {
    setPhase({ kind: 'loading' });
    try {
      const walk = await activeWalk();
      setPhase(walk ? { kind: 'active', walk } : { kind: 'setup' });
    } catch (e) {
      setPhase({ kind: 'loadError', message: describeApiError(e) });
    }
  }, [activeWalk]);

  useEffect(() => {
    load();
    contacts()
      .then((list) => setContactCount(list.items.length))
      .catch(() => setContactCount(null));
  }, [load, contacts]);

  const active = phase.kind === 'active' ? phase.walk : null;

  /** Applies a fresh copy of the walk from the server. Ended walks stop the reminders. */
  const applyWalk = useCallback((walk: Walk) => {
    if (walk.status === 'ACTIVE') {
      setPhase({ kind: 'active', walk });
    } else {
      cancelWalkReminders();
      setPhase({ kind: 'ended', walk });
    }
  }, []);

  // The countdown ticks every second while a walk is active.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [active]);

  // While this screen is open and the app is in front: share the latest position about once a
  // minute (decision 2A: never in the background), and re-read the walk to notice an escalation.
  const activeId = active?.id;
  useFocusEffect(
    useCallback(() => {
      if (!activeId) return;
      let live = true;
      const sendLocation = async () => {
        if (AppState.currentState !== 'active') return;
        const here = await locateForSos(8_000);
        if (!here || !live) return;
        walkLocation(activeId, {
          latitude: here.latitude,
          longitude: here.longitude,
          ...(here.accuracyMeters != null ? { accuracyMeters: here.accuracyMeters } : {}),
        })
          .then((walk) => live && applyWalk(walk))
          .catch((e) => {
            // 409: the walk ended meanwhile (for example the server started an SOS). Re-read it.
            if (live && (e as { status?: number }).status === 409) {
              activeWalk().then((w) => live && (w ? applyWalk(w) : load())).catch(() => {});
            }
          });
      };
      const refresh = () =>
        activeWalk()
          .then((walk) => {
            if (!live) return;
            if (walk) applyWalk(walk);
            else load(); // no longer active: show how it ended
          })
          .catch(() => {}); // offline: keep showing the walk; the server still checks it
      sendLocation();
      const locationTimer = setInterval(sendLocation, LOCATION_EVERY_MS);
      const refreshTimer = setInterval(refresh, REFRESH_EVERY_MS);
      return () => {
        live = false;
        clearInterval(locationTimer);
        clearInterval(refreshTimer);
      };
    }, [activeId, walkLocation, activeWalk, applyWalk, load]),
  );

  async function start() {
    setBusy('start');
    setError(null);
    setNotice(null);
    // Ask for location (while using the app) and notifications before the walk starts, not during it.
    const here = await locateOnce();
    const access = await ensureNotificationPermission();
    try {
      const walk = await startWalk({
        clientRequestId: requestId.current,
        durationMinutes: minutes,
        ...(here.ok
          ? {
              latitude: here.latitude,
              longitude: here.longitude,
              ...(here.accuracy != null ? { accuracyMeters: here.accuracy } : {}),
            }
          : {}),
      });
      if (access === 'granted') {
        await scheduleWalkReminders(walk).catch(() => {});
      } else {
        setNotice('Notifications are off, so you won\'t get reminders. The server still starts an SOS if you don\'t check in.');
      }
      if (!here.ok) {
        setNotice((n) => [n, 'Your location could not be found yet. It will be shared once the phone finds it.'].filter(Boolean).join(' '));
      }
      applyWalk(walk);
    } catch (e) {
      setError(describeApiError(e));
    } finally {
      setBusy(null);
    }
  }

  async function run(label: string, action: () => Promise<Walk>) {
    setBusy(label);
    setError(null);
    try {
      const walk = await action();
      if (walk.status === 'ACTIVE') {
        await scheduleWalkReminders(walk).catch(() => {});
      }
      applyWalk(walk);
    } catch (e) {
      setError(describeApiError(e));
    } finally {
      setBusy(null);
    }
  }

  function confirmEnd(walk: Walk) {
    Alert.alert('End this Safe Walk?', "Only end it if you don't need it any more. Use \"I've arrived\" when you get there.", [
      { text: 'Keep walking', style: 'cancel' },
      { text: 'End walk', style: 'destructive', onPress: () => run('cancel', () => cancelWalk(walk.id)) },
    ]);
  }

  // ---------- Loading ----------
  if (phase.kind === 'loading') {
    return (
      <Screen>
        <BackButton />
        <View style={styles.header} accessibilityLabel="Loading Safe Walk">
          <Skeleton height={34} width={200} />
          <Skeleton height={160} radius={theme.radii.lg} />
        </View>
      </Screen>
    );
  }

  if (phase.kind === 'loadError') {
    return (
      <Screen>
        <BackButton />
        <Banner tone="error" title="Couldn't load Safe Walk" message={phase.message} />
        <Button title="Try again" variant="secondary" icon="refresh" onPress={load} />
        <EmergencyNote />
      </Screen>
    );
  }

  // ---------- Setup ----------
  if (phase.kind === 'setup') {
    return (
      <Screen>
        <BackButton />
        <View style={styles.header}>
          <Text variant="title" accessibilityRole="header">
            Safe Walk
          </Text>
          <Text variant="body" color="textMuted">
            Tell SafeHerAI how long your walk should take. If you don't check in, it starts an SOS for you, even if your
            phone is off.
          </Text>
        </View>

        <Card style={styles.card}>
          <Text variant="subheading">How long will it take?</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {DURATION_CHOICES.map((choice) => {
              const selected = choice === minutes;
              return (
                <Pressable
                  key={choice}
                  onPress={() => setMinutes(choice)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${choice} minutes`}
                  style={[styles.chip, selected && styles.chipSelected]}>
                  <Text variant="label" style={selected ? styles.chipTextSelected : undefined}>
                    {choice} min
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text variant="caption" color="textSubtle">
            You'll get reminders 5 minutes before and when time is up. If you haven't checked in 10 minutes after that,
            the server starts an SOS. You can add time during the walk.
          </Text>
        </Card>

        <Card style={styles.card}>
          <View style={styles.row}>
            <Icon name="group" size={20} color={theme.colors.textMuted} />
            <Text variant="label" color="textMuted" style={styles.flex}>
              {contactCount === null
                ? 'Your trusted contacts are part of the SOS.'
                : contactCount === 0
                  ? 'You have no trusted contacts yet. The SOS will still be recorded.'
                  : `The SOS would be for your ${contactCount} trusted contact${contactCount === 1 ? '' : 's'}.`}
            </Text>
          </View>
          <View style={styles.row}>
            <Icon name="location_on" size={20} color={theme.colors.textMuted} />
            <Text variant="label" color="textMuted" style={styles.flex}>
              Your latest position is shared with the server only while this screen is open. It is never tracked in the
              background.
            </Text>
          </View>
        </Card>

        <Banner tone="warning" title="Test mode" message="SafeHerAI can't send alerts yet. If an SOS starts, nobody receives a message." />
        {error ? <Banner tone="error" message={error} /> : null}

        <Button title={`Start a ${minutes}-minute walk`} icon="directions_walk" onPress={start} loading={busy === 'start'} />
        <EmergencyNote />
      </Screen>
    );
  }

  // ---------- Ended ----------
  if (phase.kind === 'ended') {
    const { walk } = phase;
    if (walk.status === 'ESCALATED') {
      return (
        <Screen>
          <Animated.View entering={FadeIn} style={styles.header}>
            <Icon name="sos" size={56} color={theme.colors.danger} />
            <Text variant="title" accessibilityRole="header">
              SOS started
            </Text>
            <Text variant="body" color="textMuted">
              You didn't check in by {clockTime(walk.graceEndsAt)}, so SafeHerAI started an SOS for you.
            </Text>
          </Animated.View>
          {walk.testMode ? <Banner tone="warning" title="Test mode" message="Nobody was alerted. SafeHerAI can't send messages yet." /> : null}
          <Button title="Open the SOS" variant="danger" icon="sos" onPress={() => router.replace({ pathname: '/sos', params: { view: '1' } })} />
          <Button title="Close" variant="ghost" onPress={() => router.back()} />
        </Screen>
      );
    }
    return (
      <Screen centered>
        <Animated.View entering={FadeIn} style={styles.centerBlock}>
          <Icon name="check_circle" size={64} color={theme.colors.success} />
          <Text variant="title" align="center" accessibilityRole="header">
            {walk.status === 'ARRIVED' ? 'Glad you made it' : 'Safe Walk ended'}
          </Text>
          <Text variant="body" color="textMuted" align="center">
            {walk.status === 'ARRIVED' ? 'Your walk is over. Reminders are cancelled.' : 'No SOS will be started for this walk.'}
          </Text>
          <View style={styles.full}>
            <Button title="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          </View>
        </Animated.View>
      </Screen>
    );
  }

  // ---------- Active ----------
  const { walk } = phase;
  const timing = walkTiming(walk, now);
  const target = timing === 'onTime' ? Date.parse(walk.expectedArrivalAt) : Date.parse(walk.graceEndsAt);
  return (
    <Screen>
      <BackButton />
      <Animated.View entering={FadeInDown.duration(theme.motion.slow)} style={styles.header}>
        <View style={styles.row}>
          <Text variant="title" accessibilityRole="header" style={styles.flex}>
            Safe Walk
          </Text>
          <StatusPill
            label={timing === 'onTime' ? 'On the way' : timing === 'overdue' ? 'Check in now' : 'SOS starting'}
            tone={timing === 'onTime' ? 'info' : 'danger'}
          />
        </View>
      </Animated.View>

      <Card style={[styles.timerCard, timing !== 'onTime' && styles.timerCardLate]}>
        <Text variant="label" color="textMuted" align="center">
          {timing === 'onTime' ? 'Time left' : timing === 'overdue' ? 'SOS starts in' : 'Time is up'}
        </Text>
        <Text
          variant="display"
          align="center"
          style={styles.timer}
          accessibilityLabel={`${timing === 'onTime' ? 'Time left' : 'SOS starts in'} ${formatCountdown(target - now)}`}>
          {formatCountdown(target - now)}
        </Text>
        <Text variant="caption" color="textSubtle" align="center">
          {timing === 'onTime'
            ? `Arrive by ${clockTime(walk.expectedArrivalAt)}. An SOS starts at ${clockTime(walk.graceEndsAt)} if you haven't checked in.`
            : timing === 'overdue'
              ? `You were due at ${clockTime(walk.expectedArrivalAt)}. Check in or add time to stop the SOS.`
              : 'The server is starting an SOS. If you are safe, check in now.'}
        </Text>
      </Card>

      {notice ? <Banner tone="info" message={notice} /> : null}
      {error ? <Banner tone="error" message={error} /> : null}

      <Button title="I've arrived safely" icon="check_circle" onPress={() => run('arrive', () => arriveWalk(walk.id))} loading={busy === 'arrive'} />
      <View style={styles.extendRow}>
        {EXTEND_CHOICES.map((extra) => (
          <View key={extra} style={styles.flex}>
            <Button
              title={`+${extra} min`}
              variant="secondary"
              icon="more_time"
              onPress={() => run(`extend-${extra}`, () => extendWalk(walk.id, extra))}
              loading={busy === `extend-${extra}`}
            />
          </View>
        ))}
      </View>

      <SosHoldButton onActivate={() => router.push('/sos')} />

      {walk.testMode ? (
        <Text variant="caption" color="warning" align="center">
          Test mode: if an SOS starts, nobody receives a message.
        </Text>
      ) : null}
      <Text variant="caption" color="textSubtle" align="center">
        {walk.lastLocationAt ? `Location last shared at ${clockTime(walk.lastLocationAt)}. ` : 'No location shared yet. '}
        Keep this screen open to keep sharing it.
      </Text>
      <Button title="End walk without arriving" variant="ghost" onPress={() => confirmEnd(walk)} loading={busy === 'cancel'} />
    </Screen>
  );
}

function EmergencyNote() {
  return (
    <View style={styles.emergency} accessible>
      <Icon name="call" size={18} color={theme.colors.emergencyOrange} />
      <Text variant="caption" color="textMuted" style={styles.flex}>
        Safe Walk is not an emergency service. In an emergency in India, call 112.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  full: { alignSelf: 'stretch' },
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  centerBlock: { alignItems: 'center', gap: theme.spacing.md, width: '100%' },
  card: { gap: theme.spacing.sm, padding: theme.spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  chip: {
    minHeight: theme.layout.minTouchTarget,
    minWidth: 84,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.pill,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  chipTextSelected: { color: theme.colors.textOnPrimary },
  timerCard: { alignItems: 'center', gap: theme.spacing.xs, padding: theme.spacing.lg },
  timerCardLate: { borderWidth: 1, borderColor: 'rgba(255, 77, 79, 0.6)', backgroundColor: theme.colors.dangerSoft },
  timer: { fontSize: 56, lineHeight: 64 },
  extendRow: { flexDirection: 'row', gap: theme.spacing.sm },
  emergency: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, padding: theme.spacing.sm },
});
