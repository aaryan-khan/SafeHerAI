import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapView,
  NativeUserLocation,
  type CameraRef,
  type MapRef,
  type PressEventWithFeatures,
} from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  boundsOf,
  checkPoints,
  formatDistance,
  formatDuration,
  reportedCategories,
  routeColor,
  routeErrorMessage,
  routeFeatures,
  routeReportsText,
  type LatLon,
  type RouteComparison,
  type RouteOption,
} from '@/api/routes';
import { useAuth } from '@/auth/AuthContext';
import { locateOnce } from '@/map/locate';
import { DEFAULT_CENTER, MAP_STYLE_URL } from '@/map/mapData';
import { BackButton, Banner, Button, Icon, StatusPill, Text, theme, type IconName } from '@/ui';

type Step = 'start' | 'end' | 'results';

/** The results panel may use up to this share of the screen height. */
const RESULTS_HEIGHT = 0.5;

/** Reads ?lat=..&lon=.. (sent by the Map tab), or null if missing or not numbers. */
function centerFromParams(lat?: string, lon?: string): [number, number] | null {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!lat || !lon || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return [longitude, latitude];
}

function pointFeatures(start: LatLon | null, end: LatLon | null): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
  if (start) {
    features.push({ type: 'Feature', id: 'start', properties: { kind: 'start' }, geometry: { type: 'Point', coordinates: [start.longitude, start.latitude] } });
  }
  if (end) {
    features.push({ type: 'Feature', id: 'end', properties: { kind: 'end' }, geometry: { type: 'Point', coordinates: [end.longitude, end.latitude] } });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Compare walking routes (Milestone 7).
 * 1. Move the map so the pin is on the start (or use the current location).
 * 2. Move the map to the destination.
 * 3. See up to 3 routes, shortest first, with the reports near each. No route is recommended.
 */
export default function RoutesScreen() {
  const params = useLocalSearchParams<{ lat?: string; lon?: string }>();
  const fromMap = centerFromParams(params.lat, params.lon);
  const { compareRoutes } = useAuth();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);

  const [step, setStep] = useState<Step>('start');
  const [start, setStart] = useState<LatLon | null>(null);
  const [end, setEnd] = useState<LatLon | null>(null);
  const [comparison, setComparison] = useState<RouteComparison | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Use my current location"
  const [locating, setLocating] = useState(false);
  const [showUserDot, setShowUserDot] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [locationBlocked, setLocationBlocked] = useState(false);

  // Opened without a position: start at the user's last known position, if already allowed.
  useEffect(() => {
    if (fromMap) return;
    let active = true;
    (async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted) return;
        const position = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
        if (active && position) {
          cameraRef.current?.jumpTo({ center: [position.coords.longitude, position.coords.latitude], zoom: 15 });
        }
      } catch {
        // No position: the map starts at the default place, and the user moves it.
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const routeLines = useMemo(() => routeFeatures(comparison?.routes ?? [], selected), [comparison, selected]);
  const points = useMemo(() => pointFeatures(start, end), [start, end]);

  async function mapCenter(): Promise<LatLon> {
    const [longitude, latitude] = (await mapRef.current?.getCenter()) ?? fromMap ?? DEFAULT_CENTER;
    return { latitude, longitude };
  }

  async function goToMyLocation() {
    setLocationNote(null);
    setLocating(true);
    const result = await locateOnce();
    setLocating(false);
    if (!result.ok) {
      setLocationNote(result.message);
      setLocationBlocked(result.blocked);
      return;
    }
    setLocationBlocked(false);
    cameraRef.current?.flyTo({ center: [result.longitude, result.latitude], zoom: 17, duration: 700 });
    setShowUserDot(true);
    setLocationNote(
      result.accuracy
        ? `Pin moved to your location (accurate to about ${Math.round(result.accuracy)} m). Move the map if it's not quite right.`
        : "Pin moved to your location. Move the map if it's not quite right.",
    );
  }

  async function onSetStart() {
    setStart(await mapCenter());
    setError(null);
    setLocationNote(null);
    setStep('end');
  }

  async function onSetDestination() {
    if (!start) return;
    const destination = await mapCenter();
    const problem = checkPoints(start, destination);
    if (problem) {
      setError(problem);
      return;
    }
    setEnd(destination);
    await compare(start, destination);
  }

  async function compare(from: LatLon, to: LatLon) {
    setError(null);
    setComparing(true);
    try {
      const result = await compareRoutes(from, to);
      setComparison(result);
      setSelected(result.routes[0]?.number ?? null);
      setStep('results');
      const bounds = boundsOf(result.routes);
      if (bounds) {
        cameraRef.current?.fitBounds(bounds, {
          padding: { top: insets.top + 150, bottom: windowHeight * RESULTS_HEIGHT + 40, left: 40, right: 40 },
          duration: 800,
        });
      }
    } catch (e) {
      setError(routeErrorMessage(e));
    } finally {
      setComparing(false);
    }
  }

  function changeStart() {
    setStep('start');
    setError(null);
    if (start) cameraRef.current?.flyTo({ center: [start.longitude, start.latitude], duration: 500 });
    setStart(null);
  }

  function changeDestination() {
    setStep('end');
    setComparison(null);
    setSelected(null);
    setError(null);
    if (end) cameraRef.current?.flyTo({ center: [end.longitude, end.latitude], zoom: 15, duration: 500 });
    setEnd(null);
  }

  function startOver() {
    setStep('start');
    setComparison(null);
    setSelected(null);
    setError(null);
    setStart(null);
    setEnd(null);
  }

  function onRoutePress(event: NativeSyntheticEvent<PressEventWithFeatures>) {
    event.stopPropagation();
    const number = event.nativeEvent.features[0]?.properties?.number;
    if (typeof number === 'number') setSelected(number);
  }

  const picking = step === 'start' || step === 'end';
  const stepText =
    step === 'start'
      ? 'Step 1 of 2: move the map so the pin is where you start.'
      : step === 'end'
        ? 'Step 2 of 2: move the map so the pin is on your destination.'
        : comparison && comparison.routes.length > 1
          ? `${comparison.routes.length} walking routes, shortest first. Tap one to see it on the map.`
          : 'One walking route was found.';

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE_URL}
        touchRotate={false}
        touchPitch={false}
        compass={false}
        logo={false}
        attributionPosition={{ bottom: 8, left: 8 }}>
        <Camera ref={cameraRef} initialViewState={{ center: fromMap ?? DEFAULT_CENTER, zoom: fromMap ? 15 : 12 }} />
        {showUserDot ? <NativeUserLocation /> : null}

        <GeoJSONSource id="routes" data={routeLines} onPress={onRoutePress}>
          {/* A dark edge under each line so it stands out on any part of the map. */}
          <Layer
            id="route-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#0B1026', 'line-width': ['case', ['get', 'selected'], 10, 7], 'line-opacity': 0.9 }}
          />
          <Layer
            id="route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': ['get', 'color'],
              'line-width': ['case', ['get', 'selected'], 6, 4],
              'line-opacity': ['case', ['get', 'selected'], 1, 0.55],
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="route-points" data={points}>
          <Layer
            id="route-point"
            type="circle"
            paint={{
              'circle-radius': ['case', ['==', ['get', 'kind'], 'end'], 9, 7],
              'circle-color': ['case', ['==', ['get', 'kind'], 'end'], theme.colors.accent, '#FFFFFF'],
              'circle-stroke-width': 3,
              'circle-stroke-color': ['case', ['==', ['get', 'kind'], 'end'], '#FFFFFF', theme.colors.primary],
            }}
          />
        </GeoJSONSource>
      </MapView>

      {/* While picking, the pin stays in the middle and the user moves the map underneath it. */}
      {picking ? (
        <View style={styles.pin} pointerEvents="none" testID={step === 'start' ? 'start-pin' : 'end-pin'}>
          <Icon
            name={step === 'start' ? 'trip_origin' : 'location_on'}
            size={step === 'start' ? 30 : 44}
            color={step === 'start' ? '#FFFFFF' : theme.colors.accent}
          />
        </View>
      ) : null}

      {/* ---------- Top: back, title, what to do now ---------- */}
      <View style={[styles.topPanel, { top: insets.top + theme.spacing.xs }]}>
        <View style={styles.titleRow}>
          <BackButton />
          {/* Wraps instead of squeezing the title when the phone uses large text. */}
          <View style={styles.titleWrap}>
            <Text variant="subheading" accessibilityRole="header">
              Compare walking routes
            </Text>
            {comparison?.includesDemo ? <StatusPill label="Demo data" tone="warning" /> : null}
          </View>
        </View>
        <Text variant="caption" color="textMuted" accessibilityLiveRegion="polite">
          {stepText}
        </Text>
      </View>

      {/* ---------- Bottom: the controls for the current step ---------- */}
      <View style={styles.bottomArea} pointerEvents="box-none">
        {error ? (
          <View style={styles.errorBox}>
            <Banner tone="error" message={error} />
            {step === 'end' && start && end ? (
              <Button title="Try again" variant="secondary" icon="refresh" onPress={() => compare(start, end)} loading={comparing} />
            ) : null}
          </View>
        ) : null}

        {step === 'start' ? (
          <Animated.View entering={FadeInDown.duration(theme.motion.normal)} style={styles.sheet}>
            <Button title="Use my current location" variant="secondary" icon="my_location" onPress={goToMyLocation} loading={locating} />
            {locationNote ? (
              <View style={styles.locationNote} accessibilityLiveRegion="polite">
                <Text variant="caption" color="textMuted" style={styles.flex}>
                  {locationNote}
                </Text>
                {locationBlocked ? (
                  <Pressable onPress={() => Linking.openSettings()} accessibilityRole="button" hitSlop={8}>
                    <Text variant="label" color="primary">
                      Settings
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <Button title="Set start here" icon="trip_origin" onPress={onSetStart} />
            <Text variant="caption" color="textSubtle">
              To find routes, the start and destination are sent to OpenRouteService. SafeHerAI doesn't store them.
            </Text>
          </Animated.View>
        ) : null}

        {step === 'end' ? (
          <Animated.View entering={FadeInDown.duration(theme.motion.normal)} style={styles.sheet}>
            <Button title="Compare routes to here" icon="route" onPress={onSetDestination} loading={comparing} />
            <Button title="Change start" variant="ghost" icon="arrow_back" onPress={changeStart} disabled={comparing} />
          </Animated.View>
        ) : null}

        {step === 'results' && comparison ? (
          <Animated.View
            entering={FadeInDown.duration(theme.motion.normal)}
            style={[styles.sheet, styles.resultsSheet, { maxHeight: windowHeight * RESULTS_HEIGHT }]}
            testID="route-results">
            {/* The cards get the space; the details below them scroll with them. */}
            <ScrollView style={styles.resultsScroll} contentContainerStyle={styles.cards}>
              <View accessibilityRole="radiogroup" style={styles.cards}>
                {comparison.routes.map((route) => (
                  <RouteCard
                    key={route.number}
                    route={route}
                    selected={route.number === selected}
                    onPress={() => setSelected(route.number)}
                  />
                ))}
              </View>
              <Text variant="caption" color="textMuted">
                Counts are reports within {comparison.corridorMeters} m of each route in the last {comparison.windowDays} days.
              </Text>
              {comparison.includesDemo ? (
                <Text variant="caption" color="warning">
                  Some of these are made-up DEMO reports for testing, not real incidents.
                </Text>
              ) : null}
              <Text variant="caption" color="textSubtle">
                {comparison.attribution}. In an emergency in India, call 112.
              </Text>
            </ScrollView>
            {/* Always visible, however far the list is scrolled. */}
            <Text variant="caption" color="textMuted">
              Fewer reports doesn't mean a route is safe: many incidents are never reported.
            </Text>
            <View style={styles.actions}>
              <LinkButton icon="edit_location_alt" label="Change destination" onPress={changeDestination} />
              <LinkButton icon="refresh" label="New comparison" onPress={startOver} />
            </View>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

/** A small text button, so the actions take one line and leave room for the route cards. */
function LinkButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}>
      <Icon name={icon} size={18} color={theme.colors.primary} />
      <Text variant="label" color="primary">
        {label}
      </Text>
    </Pressable>
  );
}

function RouteCard({ route, selected, onPress }: { route: RouteOption; selected: boolean; onPress: () => void }) {
  const color = routeColor(route.number);
  const categories = reportedCategories(route.reports.byCategory);
  const distance = formatDistance(route.distanceMeters);
  const duration = formatDuration(route.durationSeconds);
  const reports = routeReportsText(route.reports);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`Route ${route.number}: ${distance}, about ${duration} on foot. ${reports}.`}
      testID={`route-card-${route.number}`}
      style={[styles.card, selected && { borderColor: color, backgroundColor: `${color}1F` }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <Text variant="bodyStrong" style={styles.flex}>
          Route {route.number}
        </Text>
        <Icon name="directions_walk" size={18} color={theme.colors.textMuted} />
        <Text variant="label" color="textMuted">
          {distance} · {duration}
        </Text>
      </View>
      <View style={styles.cardRow}>
        <Text variant="body" style={styles.flex}>
          {reports}
        </Text>
        {route.reports.includesDemo ? <StatusPill label="DEMO" tone="warning" /> : null}
      </View>
      {categories.length > 0 ? (
        <Text variant="caption" color="textMuted">
          {categories.map((c) => `${c.label} ${c.count}`).join(' · ')}
        </Text>
      ) : null}
    </Pressable>
  );
}

const panel = {
  backgroundColor: theme.colors.surfaceOverlay,
  borderColor: theme.colors.border,
  borderWidth: 1,
  borderRadius: theme.radii.lg,
} as const;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  flex: { flex: 1 },
  topPanel: {
    ...panel,
    position: 'absolute',
    left: theme.spacing.md,
    right: theme.spacing.md,
    padding: theme.spacing.sm,
    gap: theme.spacing.xxs,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  titleWrap: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.xs },
  // The bottom tip of the pin marks the centre of the map.
  pin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -22, marginTop: -40, width: 44, height: 44, alignItems: 'center', justifyContent: 'flex-end' },
  // Leaves a strip at the very bottom for the map's attribution (i) button.
  bottomArea: { position: 'absolute', left: theme.spacing.md, right: theme.spacing.md, bottom: 40, gap: theme.spacing.xs },
  errorBox: { gap: theme.spacing.xs },
  sheet: { ...panel, padding: theme.spacing.md, gap: theme.spacing.sm, ...theme.shadows.card },
  locationNote: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  cards: { gap: theme.spacing.xs },
  card: {
    gap: theme.spacing.xxs,
    padding: theme.spacing.sm,
    borderRadius: theme.radii.md,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceGlass,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  swatch: { width: 14, height: 14, borderRadius: 7 },
  resultsSheet: { padding: theme.spacing.sm, gap: theme.spacing.xs },
  // flexShrink lets the list give way to the note and buttons below it, but never to zero.
  resultsScroll: { flexShrink: 1, minHeight: 120 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: theme.spacing.xs },
  linkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xxs,
    minHeight: theme.layout.minTouchTarget,
    paddingHorizontal: theme.spacing.xs,
  },
  pressed: { opacity: 0.6 },
});
