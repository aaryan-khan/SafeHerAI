import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { describeApiError } from '@/api/client';
import type { Place } from '@/api/places';
import {
  checkPoints,
  formatDistance,
  formatDuration,
  routeColor,
  routeErrorMessage,
  routeReportsText,
  type LatLon,
  type RouteComparison,
  type RouteOption,
} from '@/api/routes';
import { newRequestId } from '@/api/safety';
import {
  DURATION_CHOICES,
  EXTEND_CHOICES,
  MAX_MINUTES,
  MIN_MINUTES,
  MODE_INFO,
  REFRESH_EVERY_MS,
  TRAVEL_MODES,
  VEHICLE_NUMBER_MAX,
  VEHICLE_NUMBER_PATTERN,
  clockTime,
  formatCountdown,
  walkTiming,
  type TravelMode,
  type Walk,
} from '@/api/walks';
import { useAuth } from '@/auth/AuthContext';
import { JourneyMap } from '@/journey/JourneyMap';
import {
  SEND_AT_MOST_EVERY_MS,
  clampMinutes,
  estimateSecondsLeft,
  shouldSendPosition,
  simplifyLine,
  suggestedMinutes,
} from '@/journey/progress';
import { isJourneyTracking, startJourneyTracking, stopJourneyTracking } from '@/journey/tracking';
import { locateOnce } from '@/map/locate';
import { PlaceSearch } from '@/map/PlaceSearch';
import { SosHoldButton } from '@/sos/SosHoldButton';
import { locateForSos } from '@/sos/locateForSos';
import { cancelWalkReminders, ensureNotificationPermission, scheduleWalkReminders } from '@/walk/reminders';
import { BackButton, Banner, Button, Card, Icon, Screen, Skeleton, StatusPill, Text, TextField, theme } from '@/ui';

/**
 * Safe Journey (Milestone 14; called Safe Walk before). The address stays /walk so that reminder
 * notifications from older versions still open it.
 *
 * loading - checking whether a journey is already active
 * setup   - plan it: how you travel, where to, which route, and when you should arrive
 * active  - the journey is running
 * ended   - arrived, cancelled, or the server started an SOS (escalated)
 */
type Phase =
  | { kind: 'loading' }
  | { kind: 'setup' }
  | { kind: 'active'; walk: Walk }
  | { kind: 'ended'; walk: Walk }
  | { kind: 'loadError'; message: string };

type From = { kind: 'here' } | { kind: 'place'; place: Place };

export default function WalkScreen() {
  const { startWalk, activeWalk, walkLocation, extendWalk, arriveWalk, cancelWalk, contacts, compareRoutes } = useAuth();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [contactCount, setContactCount] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const requestId = useRef(newRequestId());

  // ---------- Planning ----------
  const [mode, setMode] = useState<TravelMode>('WALK');
  const [from, setFrom] = useState<From>({ kind: 'here' });
  const [changingFrom, setChangingFrom] = useState(false);
  const [to, setTo] = useState<Place | null>(null);
  const [comparison, setComparison] = useState<{ result: RouteComparison; start: LatLon } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number>(20);
  const [fromRoute, setFromRoute] = useState(false);
  const [vehicle, setVehicle] = useState('');
  const [vehicleError, setVehicleError] = useState<string | undefined>();
  const [pageScrolls, setPageScrolls] = useState(true);

  // ---------- During the journey ----------
  const [position, setPosition] = useState<LatLon | null>(null);
  const lastSent = useRef<{ at: number; position: LatLon } | null>(null);
  /** Whether tracking with the screen off is running. If so, it sends the position and this screen doesn't. */
  const [background, setBackground] = useState(false);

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
  const activeJourneyId = active?.id;

  /** Applies a fresh copy of the journey from the server. Ended journeys stop the reminders. */
  const applyWalk = useCallback((walk: Walk) => {
    if (walk.status === 'ACTIVE') {
      setPhase({ kind: 'active', walk });
    } else {
      cancelWalkReminders();
      stopJourneyTracking();
      setBackground(false);
      setPhase({ kind: 'ended', walk });
    }
  }, []);

  // Tracking with the screen off: make sure it runs while a journey is active and this screen is open
  // (for example after the phone restarted). It can only be started while the app is open.
  useEffect(() => {
    if (!activeJourneyId) return;
    let live = true;
    (async () => {
      const running = await isJourneyTracking();
      const result = running ? 'started' : AppState.currentState === 'active' ? await startJourneyTracking(activeJourneyId) : 'failed';
      if (live) setBackground(result === 'started');
    })();
    return () => {
      live = false;
    };
  }, [activeJourneyId]);

  // The countdown ticks every second while a journey is active.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [active]);

  // While this screen is open and the app is in front: check the position every 15 seconds for the
  // time-left estimate, and send it to the server every minute or after moving 100 m (decision 4A).
  // Re-read the journey every 30 seconds to notice an escalation.
  const activeId = active?.id;
  useFocusEffect(
    useCallback(() => {
      if (!activeId) return;
      let live = true;
      const track = async () => {
        if (AppState.currentState !== 'active') return;
        const here = await locateForSos(8_000);
        if (!here || !live) return;
        const point = { latitude: here.latitude, longitude: here.longitude };
        setPosition(point);
        if ((await isJourneyTracking()) || !live) return; // the background tracking sends it
        const at = Date.now();
        if (!shouldSendPosition(lastSent.current, point, at)) return;
        lastSent.current = { at, position: point };
        walkLocation(activeId, { ...point, ...(here.accuracyMeters != null ? { accuracyMeters: here.accuracyMeters } : {}) })
          .then((walk) => live && applyWalk(walk))
          .catch((e) => {
            // 409: the journey ended meanwhile (for example the server started an SOS). Re-read it.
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
          .catch(() => {}); // offline: keep showing the journey; the server still checks it
      track();
      const trackTimer = setInterval(track, SEND_AT_MOST_EVERY_MS);
      const refreshTimer = setInterval(refresh, REFRESH_EVERY_MS);
      return () => {
        live = false;
        clearInterval(trackTimer);
        clearInterval(refreshTimer);
      };
    }, [activeId, walkLocation, activeWalk, applyWalk, load]),
  );

  // ---------- Planning actions ----------

  function clearRoutes() {
    setComparison(null);
    setSelected(null);
    setRouteError(null);
    setFromRoute(false);
  }

  function chooseMode(next: TravelMode) {
    if (next === mode) return;
    setMode(next);
    clearRoutes();
    if (next !== 'CAR') {
      setVehicle('');
      setVehicleError(undefined);
    }
  }

  function chooseRoute(route: RouteOption) {
    setSelected(route.number);
    setMinutes(suggestedMinutes(route.durationSeconds));
    setFromRoute(true);
  }

  function chooseMinutes(next: number) {
    setMinutes(clampMinutes(next));
    setFromRoute(false);
  }

  async function findRoutes() {
    if (!to || mode === 'TRANSIT') return;
    setRouteError(null);
    setBusy('routes');
    try {
      let start: LatLon;
      if (from.kind === 'place') {
        start = { latitude: from.place.latitude, longitude: from.place.longitude };
      } else {
        const here = await locateOnce();
        if (!here.ok) {
          setRouteError(`${here.message} You can search for your starting place instead.`);
          return;
        }
        start = { latitude: here.latitude, longitude: here.longitude };
      }
      const end = { latitude: to.latitude, longitude: to.longitude };
      const problem = checkPoints(start, end, mode);
      if (problem) {
        setRouteError(problem);
        return;
      }
      const result = await compareRoutes(start, end, mode);
      setComparison({ result, start });
      const first = result.routes[0];
      if (first) chooseRoute(first);
    } catch (e) {
      setRouteError(routeErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const chosenRoute = comparison?.result.routes.find((r) => r.number === selected) ?? null;

  async function start() {
    const cleanVehicle = vehicle.trim().replace(/\s+/g, ' ').toUpperCase();
    if (mode === 'CAR' && cleanVehicle && (cleanVehicle.length > VEHICLE_NUMBER_MAX || !VEHICLE_NUMBER_PATTERN.test(cleanVehicle))) {
      setVehicleError('Use up to 20 letters, digits, spaces or hyphens, like MH 01 AB 1234.');
      return;
    }
    setVehicleError(undefined);
    setBusy('start');
    setError(null);
    setNotice(null);
    // Ask for location (while using the app) and notifications before the journey starts, not during it.
    const here = await locateOnce();
    const access = await ensureNotificationPermission();
    try {
      const walk = await startWalk({
        clientRequestId: requestId.current,
        durationMinutes: minutes,
        mode,
        ...(to ? { destinationLatitude: to.latitude, destinationLongitude: to.longitude } : {}),
        ...(chosenRoute && mode !== 'TRANSIT'
          ? {
              route: {
                line: simplifyLine(chosenRoute.line),
                distanceMeters: chosenRoute.distanceMeters,
                durationSeconds: chosenRoute.durationSeconds,
              },
            }
          : {}),
        ...(mode === 'CAR' && cleanVehicle ? { vehicleNumber: cleanVehicle } : {}),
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
        setNotice("Notifications are off, so you won't get reminders. The server still starts an SOS if you don't check in.");
      }
      if (!here.ok) {
        setNotice((n) => [n, 'Your location could not be found yet. It will be shared once the phone finds it.'].filter(Boolean).join(' '));
      }
      if (here.ok) setPosition({ latitude: here.latitude, longitude: here.longitude });
      const tracking = await startJourneyTracking(walk.id);
      setBackground(tracking === 'started');
      if (tracking !== 'started') {
        setNotice((n) =>
          [n, "Sharing with the screen off couldn't start, so keep this screen open to keep sharing your position."].filter(Boolean).join(' '),
        );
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
    Alert.alert('End this Safe Journey?', "Only end it if you don't need it any more. Use \"I've arrived\" when you get there.", [
      { text: 'Keep going', style: 'cancel' },
      { text: 'End journey', style: 'destructive', onPress: () => run('cancel', () => cancelWalk(walk.id)) },
    ]);
  }

  // ---------- Loading ----------
  if (phase.kind === 'loading') {
    return (
      <Screen>
        <BackButton />
        <View style={styles.header} accessibilityLabel="Loading Safe Journey">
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
        <Banner tone="error" title="Couldn't load Safe Journey" message={phase.message} />
        <Button title="Try again" variant="secondary" icon="refresh" onPress={load} />
        <EmergencyNote />
      </Screen>
    );
  }

  // ---------- Setup (planning) ----------
  if (phase.kind === 'setup') {
    const hasRoutes = MODE_INFO[mode].hasRoutes;
    return (
      <Screen scrollEnabled={pageScrolls}>
        <BackButton />
        <View style={styles.header}>
          <Text variant="title" accessibilityRole="header">
            Safe Journey
          </Text>
          <Text variant="body" color="textMuted">
            Tell SafeHerAI how you're travelling and when you should arrive. If you don't check in, it starts an SOS for
            you, even if your phone is off.
          </Text>
        </View>

        {/* ---------- How ---------- */}
        <Card style={styles.card}>
          <Text variant="subheading">How are you travelling?</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {TRAVEL_MODES.map((m) => {
              const isSelected = m === mode;
              return (
                <Pressable
                  key={m}
                  onPress={() => chooseMode(m)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  accessibilityLabel={MODE_INFO[m].label}
                  style={[styles.modeChip, isSelected && styles.chipSelected]}>
                  <Icon name={MODE_INFO[m].icon} size={20} color={isSelected ? theme.colors.textOnPrimary : theme.colors.textMuted} />
                  <Text variant="label" style={isSelected ? styles.chipTextSelected : undefined}>
                    {MODE_INFO[m].label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {!hasRoutes ? (
            <Text variant="caption" color="textSubtle">
              SafeHerAI can't plan bus, metro or train routes, so this is a timer: choose when you should arrive.
            </Text>
          ) : null}
        </Card>

        {/* ---------- Where ---------- */}
        <Card style={styles.card}>
          <Text variant="subheading">Where to?</Text>
          {to ? (
            <ChosenPlace
              icon="location_on"
              label="To"
              place={to}
              onClear={() => {
                setTo(null);
                clearRoutes();
              }}
            />
          ) : (
            <PlaceSearch
              getNear={async () => null}
              onPick={(place) => {
                setTo(place);
                clearRoutes();
              }}
              placeholder={hasRoutes ? 'Search for your destination' : 'Search for your destination (optional)'}
            />
          )}

          {hasRoutes ? (
            <>
              {from.kind === 'place' ? (
                <ChosenPlace
                  icon="trip_origin"
                  label="From"
                  place={from.place}
                  onClear={() => {
                    setFrom({ kind: 'here' });
                    clearRoutes();
                  }}
                />
              ) : changingFrom ? (
                <PlaceSearch
                  getNear={async () => (to ? { latitude: to.latitude, longitude: to.longitude } : null)}
                  onPick={(place) => {
                    setFrom({ kind: 'place', place });
                    setChangingFrom(false);
                    clearRoutes();
                  }}
                  placeholder="Search for where you're starting"
                />
              ) : (
                <View style={styles.row}>
                  <Icon name="my_location" size={20} color={theme.colors.textMuted} />
                  <Text variant="label" color="textMuted" style={styles.flex}>
                    From: your current location
                  </Text>
                  <Pressable onPress={() => setChangingFrom(true)} accessibilityRole="button" accessibilityLabel="Change starting place" hitSlop={8}>
                    <Text variant="label" color="primary">
                      Change
                    </Text>
                  </Pressable>
                </View>
              )}
              <Button
                title={comparison ? 'Find routes again' : 'Show routes'}
                variant="secondary"
                icon="route"
                onPress={findRoutes}
                loading={busy === 'routes'}
                disabled={!to}
              />
              {!to ? (
                <Text variant="caption" color="textSubtle">
                  Choose a destination to see routes, or skip routes and just set a time below.
                </Text>
              ) : null}
              {routeError ? <Banner tone="error" message={routeError} /> : null}
            </>
          ) : null}
        </Card>

        {/* ---------- Routes ---------- */}
        {comparison && hasRoutes ? (
          <Animated.View entering={FadeInDown.duration(theme.motion.normal)} style={styles.section}>
            <JourneyMap
              routes={comparison.result.routes}
              selected={selected}
              start={comparison.start}
              end={to ? { latitude: to.latitude, longitude: to.longitude } : null}
              onRoutePress={(number) => {
                const route = comparison.result.routes.find((r) => r.number === number);
                if (route) chooseRoute(route);
              }}
              onTouchingChange={(touching) => setPageScrolls(!touching)}
            />
            {comparison.result.includesDemo ? (
              <Text variant="caption" color="warning">
                Includes made-up DEMO reports for testing. They are not real incidents.
              </Text>
            ) : null}
            <View accessibilityRole="radiogroup" style={styles.section}>
              {comparison.result.routes.map((route) => (
                <RouteCard key={route.number} route={route} selected={route.number === selected} onPress={() => chooseRoute(route)} />
              ))}
            </View>
            <Text variant="caption" color="textSubtle">
              Times are estimates without live traffic: in traffic it can take much longer. Routes are shortest first.
              Fewer reports doesn't mean a route is safe. {comparison.result.attribution}
            </Text>
          </Animated.View>
        ) : null}

        {/* ---------- When ---------- */}
        <Card style={styles.card}>
          <Text variant="subheading">When should you arrive?</Text>
          <View style={styles.stepper}>
            <Button title="−5" variant="secondary" onPress={() => chooseMinutes(minutes - 5)} disabled={minutes <= MIN_MINUTES} />
            <View style={styles.stepperValue} accessible accessibilityLabel={`${minutes} minutes from now`} accessibilityLiveRegion="polite">
              <Text variant="heading" align="center">
                {formatDuration(minutes * 60)}
              </Text>
              <Text variant="caption" color="textSubtle" align="center">
                from now
              </Text>
            </View>
            <Button title="+5" variant="secondary" onPress={() => chooseMinutes(minutes + 5)} disabled={minutes >= MAX_MINUTES} />
          </View>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {DURATION_CHOICES.map((choice) => {
              const isSelected = choice === minutes;
              return (
                <Pressable
                  key={choice}
                  onPress={() => chooseMinutes(choice)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  accessibilityLabel={`${choice} minutes`}
                  style={[styles.chip, isSelected && styles.chipSelected]}>
                  <Text variant="label" style={isSelected ? styles.chipTextSelected : undefined}>
                    {choice} min
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text variant="caption" color="textSubtle">
            {fromRoute && chosenRoute
              ? `Set from route ${chosenRoute.number}'s estimate (${formatDuration(chosenRoute.durationSeconds)}) plus 10 minutes. Add more if traffic is likely. `
              : ''}
            You'll get reminders 5 minutes before and when time is up. If you haven't checked in 10 minutes after that, the
            server starts an SOS. You can add time during the journey.
          </Text>
        </Card>

        {/* ---------- Cab details ---------- */}
        {mode === 'CAR' ? (
          <Card style={styles.card}>
            <TextField
              label="Vehicle number (optional)"
              icon="local_taxi"
              value={vehicle}
              onChangeText={(text) => {
                setVehicle(text);
                setVehicleError(undefined);
              }}
              placeholder="e.g. MH 01 AB 1234"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={VEHICLE_NUMBER_MAX}
              error={vehicleError}
              hint="Kept only until you arrive. If an SOS starts, it's included in the SOS details."
            />
          </Card>
        ) : null}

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
              During the journey your latest position is shared with the server, also with the screen off, while a
              "Safe Journey is on" notification shows. It stops when the journey ends. Only the latest one is kept,
              never a trail.
            </Text>
          </View>
        </Card>

        <Banner tone="warning" title="Test mode" message="SafeHerAI can't send alerts yet. If an SOS starts, nobody receives a message." />
        {error ? <Banner tone="error" message={error} /> : null}

        <Button title="Start Safe Journey" icon={MODE_INFO[mode].icon} onPress={start} loading={busy === 'start'} />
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
            {walk.status === 'ARRIVED' ? 'Glad you made it' : 'Safe Journey ended'}
          </Text>
          <Text variant="body" color="textMuted" align="center">
            {walk.status === 'ARRIVED'
              ? 'Your journey is over. Reminders are cancelled, and the route and vehicle number are deleted.'
              : 'No SOS will be started for this journey.'}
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
  const journeyMode: TravelMode = walk.mode ?? 'WALK';
  const destination =
    walk.destinationLatitude != null && walk.destinationLongitude != null
      ? { latitude: walk.destinationLatitude, longitude: walk.destinationLongitude }
      : null;
  const secondsLeft = estimateSecondsLeft(walk.route, position);
  return (
    <Screen scrollEnabled={pageScrolls}>
      <BackButton />
      <Animated.View entering={FadeInDown.duration(theme.motion.slow)} style={styles.header}>
        <View style={styles.row}>
          <Text variant="title" accessibilityRole="header" style={styles.flex}>
            Safe Journey
          </Text>
          <StatusPill
            label={timing === 'onTime' ? 'On the way' : timing === 'overdue' ? 'Check in now' : 'SOS starting'}
            tone={timing === 'onTime' ? 'info' : 'danger'}
          />
        </View>
        <View style={styles.row}>
          <Icon name={MODE_INFO[journeyMode].icon} size={20} color={theme.colors.textMuted} />
          <Text variant="label" color="textMuted" style={styles.flex}>
            {MODE_INFO[journeyMode].travelling}
            {walk.vehicleNumber ? ` · vehicle ${walk.vehicleNumber}` : ''}
          </Text>
        </View>
      </Animated.View>

      {walk.route || destination ? (
        <JourneyMap
          routes={walk.route ? [{ number: 1, line: walk.route.line }] : []}
          selected={1}
          end={destination}
          showUser
          height={230}
          onTouchingChange={(touching) => setPageScrolls(!touching)}
        />
      ) : null}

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

      {walk.route ? (
        <View style={styles.row} accessibilityLiveRegion="polite" testID="route-estimate">
          <Icon name="route" size={20} color={theme.colors.textMuted} />
          <Text variant="label" color="textMuted" style={styles.flex}>
            {secondsLeft != null
              ? `About ${formatDuration(secondsLeft)} to go on your route (estimate, no live traffic).`
              : position
                ? "You're away from your chosen route, so there's no time estimate."
                : 'Finding your position for a time estimate…'}
          </Text>
        </View>
      ) : null}

      {notice ? <Banner tone="info" message={notice} /> : null}
      {error ? <Banner tone="error" message={error} /> : null}

      <Button title="I've arrived safely" icon="check_circle" onPress={() => run('arrive', () => arriveWalk(walk.id))} loading={busy === 'arrive'} />
      <Text variant="label" color="textMuted">
        Need more time?
      </Text>
      <View style={styles.extendGrid}>
        {EXTEND_CHOICES.map((extra) => (
          <View key={extra} style={styles.extendCell}>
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
        {background
          ? 'It keeps being shared with the screen off while the "Safe Journey is on" notification shows.'
          : 'Keep this screen open to keep sharing it.'}
      </Text>
      <Button title="End journey without arriving" variant="ghost" onPress={() => confirmEnd(walk)} loading={busy === 'cancel'} />
    </Screen>
  );
}

function ChosenPlace({ icon, label, place, onClear }: { icon: 'location_on' | 'trip_origin'; label: string; place: Place; onClear: () => void }) {
  return (
    <View style={styles.row}>
      <Icon name={icon} size={20} color={icon === 'location_on' ? theme.colors.accent : theme.colors.textMuted} />
      <View style={styles.flex}>
        <Text variant="label">
          {label}: {place.name}
        </Text>
        {place.detail ? (
          <Text variant="caption" color="textMuted">
            {place.detail}
          </Text>
        ) : null}
      </View>
      <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel={`Change ${label === 'To' ? 'destination' : 'starting place'}`} hitSlop={8}>
        <Icon name="close" size={20} color={theme.colors.textMuted} />
      </Pressable>
    </View>
  );
}

function RouteCard({ route, selected, onPress }: { route: RouteOption; selected: boolean; onPress: () => void }) {
  const reports = routeReportsText(route.reports);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`Route ${route.number}: about ${formatDuration(route.durationSeconds)}, ${formatDistance(route.distanceMeters)}, ${reports}`}
      style={[styles.routeCard, selected && styles.routeCardSelected]}>
      <View style={[styles.routeSwatch, { backgroundColor: routeColor(route.number) }]} />
      <View style={styles.flex}>
        <Text variant="label">
          Route {route.number} · about {formatDuration(route.durationSeconds)}
        </Text>
        <Text variant="caption" color="textMuted">
          {formatDistance(route.distanceMeters)} · {reports} nearby
        </Text>
      </View>
      {selected ? <Icon name="check_circle" size={22} color={theme.colors.primary} /> : null}
    </Pressable>
  );
}

function EmergencyNote() {
  return (
    <View style={styles.emergency} accessible>
      <Icon name="call" size={18} color={theme.colors.emergencyOrange} />
      <Text variant="caption" color="textMuted" style={styles.flex}>
        Safe Journey is not an emergency service. In an emergency in India, call 112.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  full: { alignSelf: 'stretch' },
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  section: { gap: theme.spacing.sm },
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
  modeChip: {
    minHeight: theme.layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.pill,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  chipSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  chipTextSelected: { color: theme.colors.textOnPrimary },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  stepperValue: { flex: 1 },
  routeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.layout.minTouchTarget,
    padding: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceGlass,
  },
  routeCardSelected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  routeSwatch: { width: 8, alignSelf: 'stretch', borderRadius: 4 },
  timerCard: { alignItems: 'center', gap: theme.spacing.xs, padding: theme.spacing.lg },
  timerCardLate: { borderWidth: 1, borderColor: 'rgba(255, 77, 79, 0.6)', backgroundColor: theme.colors.dangerSoft },
  timer: { fontSize: 56, lineHeight: 64 },
  extendGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  extendCell: { flexGrow: 1, flexBasis: '45%' },
  emergency: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, padding: theme.spacing.sm },
});
