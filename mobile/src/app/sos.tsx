import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { describeApiError } from '@/api/client';
import {
  EMERGENCY_DIAL_URL,
  SOS_COUNTDOWN_SECONDS,
  alertStatusLabel,
  newRequestId,
  smsUrl,
  sosMessage,
  type Contact,
  type SosEvent,
} from '@/api/safety';
import { useAuth } from '@/auth/AuthContext';
import { locateForSos, type SosLocation } from '@/sos/locateForSos';
import { Banner, Button, Card, Icon, Screen, StatusPill, Text, theme } from '@/ui';

/**
 * opening   - showing an SOS that is already active (opened from Home), no countdown
 * countdown - 3, 2, 1 with a big Cancel. Nothing has happened yet.
 * starting  - telling the server
 * active    - SOS is recorded; Call 112, Text my contacts, I'm safe
 * failed    - the server couldn't be told; Call 112 and texting still work
 * resolved  - "I'm safe" was confirmed
 * cancelled - Cancel was pressed during the countdown; nothing is ever sent
 */
type Phase =
  | { kind: 'opening' }
  | { kind: 'countdown'; secondsLeft: number }
  | { kind: 'starting' }
  | { kind: 'active'; event: SosEvent }
  | { kind: 'failed'; message: string; whileOpening?: boolean }
  | { kind: 'resolved' }
  | { kind: 'cancelled' };

/** After the countdown, wait at most this long for a location before starting without one. */
const LOCATION_GRACE_MS = 2_000;

export default function SosScreen() {
  const { state, startSos, resolveSos, activeSos, contacts: loadContacts } = useAuth();
  // ?view=1 opens the SOS that is already active, without a new countdown.
  const { view } = useLocalSearchParams<{ view?: string }>();
  const [phase, setPhase] = useState<Phase>(
    view === '1' ? { kind: 'opening' } : { kind: 'countdown', secondsLeft: SOS_COUNTDOWN_SECONDS },
  );
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [location, setLocation] = useState<SosLocation | null>(null);
  const [resolving, setResolving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // One id for this SOS. Retrying with it can never create a second SOS on the server.
  const requestId = useRef(newRequestId());
  const locationPromise = useRef<Promise<SosLocation | null> | null>(null);
  const cancelled = useRef(false);

  const name = state.status === 'signedIn' ? state.user.displayName : 'A SafeHerAI user';

  // Start finding the location and loading contacts as soon as the screen opens (during the countdown).
  useEffect(() => {
    cancelled.current = false;
    locationPromise.current = locateForSos().then((found) => {
      setLocation(found);
      return found;
    });
    loadContacts()
      .then((list) => setContacts(list.items))
      .catch(() => setContacts(null)); // texting still opens the SMS app, just without numbers
    return () => {
      cancelled.current = true;
    };
  }, [loadContacts]);

  const send = useCallback(async () => {
    if (cancelled.current) return;
    setPhase({ kind: 'starting' });
    const found = await Promise.race([
      locationPromise.current ?? Promise.resolve(null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), LOCATION_GRACE_MS)),
    ]);
    if (cancelled.current) return;
    try {
      const event = await startSos({
        clientRequestId: requestId.current,
        ...(found
          ? {
              latitude: found.latitude,
              longitude: found.longitude,
              ...(found.accuracyMeters != null ? { accuracyMeters: found.accuracyMeters } : {}),
            }
          : {}),
      });
      if (cancelled.current) return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setPhase({ kind: 'active', event });
    } catch (error) {
      if (cancelled.current) return;
      setPhase({ kind: 'failed', message: describeApiError(error) });
    }
  }, [startSos]);

  // Opened from Home's "SOS is active" card: load it. If it has ended meanwhile, there's nothing to show.
  const openActive = useCallback(() => {
    setPhase({ kind: 'opening' });
    activeSos()
      .then((event) => {
        if (cancelled.current) return;
        if (event) setPhase({ kind: 'active', event });
        else setPhase({ kind: 'resolved' });
      })
      .catch((error) => !cancelled.current && setPhase({ kind: 'failed', message: describeApiError(error), whileOpening: true }));
  }, [activeSos]);

  useEffect(() => {
    if (view === '1') openActive();
  }, [view, openActive]);

  // The countdown: one tick per second, then start.
  useEffect(() => {
    if (phase.kind !== 'countdown') return;
    if (phase.secondsLeft === 0) {
      send();
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    const timer = setTimeout(() => setPhase({ kind: 'countdown', secondsLeft: phase.secondsLeft - 1 }), 1_000);
    return () => clearTimeout(timer);
  }, [phase, send]);

  // Android back button: during the countdown it cancels, like the Cancel button.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (phase.kind === 'countdown') {
        cancel();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [phase.kind]);

  function cancel() {
    // Stop the countdown here, not only by leaving the screen, so it can never reach zero.
    cancelled.current = true;
    setPhase({ kind: 'cancelled' });
    close();
  }

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace('/home');
  }

  async function call112() {
    setActionError(null);
    try {
      await Linking.openURL(EMERGENCY_DIAL_URL); // opens the dialer; the user presses call
    } catch {
      setActionError("Couldn't open the phone dialer. Dial 112 yourself.");
    }
  }

  async function textContacts() {
    setActionError(null);
    const where =
      phase.kind === 'active' && phase.event.latitude != null && phase.event.longitude != null
        ? { latitude: phase.event.latitude, longitude: phase.event.longitude, accuracyMeters: phase.event.accuracyMeters }
        : location;
    const url = smsUrl((contacts ?? []).map((c) => c.phone), sosMessage(name, where));
    try {
      await Linking.openURL(url); // opens the SMS app; the user presses send
    } catch {
      setActionError("Couldn't open your messages app.");
    }
  }

  function confirmSafe(event: SosEvent) {
    Alert.alert('Are you safe?', 'This ends the SOS.', [
      { text: 'Not yet', style: 'cancel' },
      { text: "I'm safe", onPress: () => markSafe(event) },
    ]);
  }

  async function markSafe(event: SosEvent) {
    setResolving(true);
    setActionError(null);
    try {
      await resolveSos(event.id);
      setPhase({ kind: 'resolved' });
    } catch (error) {
      setActionError(describeApiError(error));
    } finally {
      setResolving(false);
    }
  }

  if (phase.kind === 'cancelled') {
    return null; // leaving the screen
  }

  // ---------- Countdown ----------
  if (phase.kind === 'countdown') {
    return (
      <Screen scroll={false} centered>
        <View style={styles.countdown}>
          <Text variant="heading" align="center" accessibilityRole="header">
            Starting SOS in
          </Text>
          <Animated.View key={phase.secondsLeft} entering={ZoomIn.duration(theme.motion.normal)} style={styles.circle}>
            <LinearGradient colors={theme.gradients.emergency} style={[StyleSheet.absoluteFill, styles.circleFill]} />
            <Text
              variant="display"
              style={styles.number}
              accessibilityLiveRegion="assertive"
              accessibilityLabel={`${phase.secondsLeft} seconds`}>
              {phase.secondsLeft}
            </Text>
          </Animated.View>
          <Text variant="body" color="textMuted" align="center">
            Tap Cancel if this was a mistake.
          </Text>
          <View style={styles.full}>
            <Pressable
              onPress={cancel}
              accessibilityRole="button"
              accessibilityLabel="Cancel SOS"
              style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
              <Icon name="close" size={28} color={theme.colors.text} />
              <Text variant="heading">Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Screen>
    );
  }

  // ---------- Starting, or opening an active SOS ----------
  if (phase.kind === 'starting' || phase.kind === 'opening') {
    return (
      <Screen scroll={false} centered>
        <View style={styles.countdown} accessibilityLiveRegion="polite">
          <Icon name="sos" size={56} color={theme.colors.danger} />
          <Text variant="heading" align="center">
            {phase.kind === 'starting' ? 'Starting SOS…' : 'Opening your SOS…'}
          </Text>
          <EmergencyActions onCall={call112} onText={textContacts} contacts={contacts} />
        </View>
      </Screen>
    );
  }

  // ---------- Resolved ----------
  if (phase.kind === 'resolved') {
    return (
      <Screen centered>
        <Animated.View entering={FadeIn} style={styles.countdown}>
          <Icon name="check_circle" size={64} color={theme.colors.success} />
          <Text variant="title" align="center" accessibilityRole="header">
            Glad you're safe
          </Text>
          <Text variant="body" color="textMuted" align="center">
            The SOS has ended. If you texted anyone, let them know you're safe too.
          </Text>
          <View style={styles.full}>
            <Button title="Done" onPress={close} />
          </View>
        </Animated.View>
      </Screen>
    );
  }

  // ---------- Failed ----------
  if (phase.kind === 'failed') {
    return (
      <Screen>
        <View style={styles.header}>
          <Text variant="title" accessibilityRole="header">
            {phase.whileOpening ? "Couldn't open your SOS" : 'SOS not recorded'}
          </Text>
        </View>
        <Banner
          tone="error"
          title="SafeHerAI couldn't reach its server"
          message={
            phase.whileOpening
              ? `${phase.message} Call 112 or text your contacts yourself if you need help.`
              : `${phase.message} Your SOS was not recorded. Call 112 or text your contacts yourself.`
          }
        />
        <EmergencyActions onCall={call112} onText={textContacts} contacts={contacts} />
        {actionError ? <Banner tone="error" message={actionError} /> : null}
        <Button title="Try again" variant="secondary" icon="refresh" onPress={phase.whileOpening ? openActive : send} />
        <Button title="Close" variant="ghost" onPress={close} />
      </Screen>
    );
  }

  // ---------- Active ----------
  const { event } = phase;
  return (
    <Screen>
      <Animated.View entering={FadeInDown.duration(theme.motion.slow)} style={styles.header}>
        <View style={styles.activeTitle}>
          <View style={styles.pulseDot} />
          <Text variant="title" accessibilityRole="header">
            SOS active
          </Text>
        </View>
        <Text variant="body" color="textMuted">
          Started {new Date(event.startedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          {event.latitude != null
            ? `, with your location${event.accuracyMeters ? ` (about ${Math.round(event.accuracyMeters)} m)` : ''}.`
            : ', without a location.'}
        </Text>
      </Animated.View>

      {event.testMode ? (
        <Banner
          tone="warning"
          title="Test mode"
          message="No messages were sent to your contacts. SafeHerAI can't send alerts yet. Use the buttons below to call or text yourself."
        />
      ) : null}

      <EmergencyActions onCall={call112} onText={textContacts} contacts={contacts} />
      {actionError ? <Banner tone="error" message={actionError} /> : null}

      <Card style={styles.alerts}>
        <Text variant="overline" color="textSubtle">
          YOUR TRUSTED CONTACTS
        </Text>
        {event.alerts.length === 0 ? (
          <Text variant="label" color="textMuted">
            You have no trusted contacts yet. Add them in Profile → Trusted contacts.
          </Text>
        ) : (
          event.alerts.map((alert, index) => (
            <View key={`${alert.contactName}-${index}`} style={styles.alertRow}>
              <Icon name="person" size={20} color={theme.colors.textMuted} />
              {/* Name, number and status stacked, so a long status can never squeeze the name. */}
              <View style={styles.alertTexts}>
                <Text variant="bodyStrong">{alert.contactName}</Text>
                <Text variant="caption" color="textSubtle">
                  Number ending {alert.phoneLast4}
                </Text>
                <StatusPill
                  label={alertStatusLabel(alert.status)}
                  tone={alert.status === 'SENT' ? 'success' : alert.status === 'FAILED' ? 'danger' : 'warning'}
                />
              </View>
            </View>
          ))
        )}
      </Card>

      <Button title="I'm safe" variant="secondary" icon="check_circle" onPress={() => confirmSafe(event)} loading={resolving} />
      <Text variant="caption" color="textSubtle" align="center">
        You can leave this screen. The SOS stays active until you tap "I'm safe".
      </Text>
    </Screen>
  );
}

/** Call 112 and Text my contacts. They work even when the SafeHerAI server can't be reached. */
function EmergencyActions({ onCall, onText, contacts }: { onCall: () => void; onText: () => void; contacts: Contact[] | null }) {
  const count = contacts?.length ?? 0;
  return (
    <View style={styles.actions}>
      <Button title="Call 112" variant="danger" icon="call" onPress={onCall} accessibilityHint="Opens the phone dialer with 112. You press call." />
      <Button
        title={count > 0 ? `Text my contacts (${count})` : 'Open messages'}
        variant="secondary"
        icon="sms"
        onPress={onText}
        accessibilityHint="Opens your messages app with an SOS text. You press send."
      />
      <Text variant="caption" color="textSubtle" align="center">
        These open your phone's dialer and messages app. Nothing is called or sent until you press it there.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  full: { alignSelf: 'stretch' },
  countdown: { alignItems: 'center', gap: theme.spacing.lg, width: '100%' },
  circle: { width: 168, height: 168, borderRadius: 84, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  circleFill: { borderRadius: 84 },
  number: { color: theme.colors.textOnPrimary, fontSize: 72, lineHeight: 84 },
  cancel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    minHeight: 72,
    borderRadius: theme.radii.lg,
    borderWidth: 2,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceRaised,
  },
  pressed: { opacity: 0.8 },
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  activeTitle: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  pulseDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: theme.colors.danger },
  actions: { gap: theme.spacing.sm },
  alerts: { gap: theme.spacing.sm },
  alertRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  alertTexts: { flex: 1, gap: 4, alignItems: 'flex-start' },
});
