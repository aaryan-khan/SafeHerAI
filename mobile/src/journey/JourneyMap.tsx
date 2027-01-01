import { Camera, GeoJSONSource, Layer, Map as MapView, NativeUserLocation, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { routeColor, type LatLon } from '@/api/routes';
import { DEFAULT_CENTER, MAP_STYLE_URL } from '@/map/mapData';
import { theme } from '@/ui';

type Line = { number: number; line: [number, number][] };

type Props = {
  routes: Line[];
  /** The chosen route, drawn on top and thicker. */
  selected: number | null;
  start?: LatLon | null;
  end?: LatLon | null;
  /** Shows the phone's own position (the blue dot). */
  showUser?: boolean;
  height?: number;
  onRoutePress?: (number: number) => void;
  /** Lets the page stop scrolling while a finger is on the map. */
  onTouchingChange?: (touching: boolean) => void;
};

/**
 * A small map for Safe Journey: coloured routes, the start and destination, and optionally the
 * phone's position. Route colours are deliberately not green/amber/red (no "safe"/"unsafe" meaning).
 */
export function JourneyMap({ routes, selected, start, end, showUser = false, height = 260, onRoutePress, onTouchingChange }: Props) {
  const cameraRef = useRef<CameraRef>(null);
  const [loaded, setLoaded] = useState(false);

  const lines = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString>>(() => {
    const ordered = [...routes].sort((a, b) => Number(a.number === selected) - Number(b.number === selected));
    return {
      type: 'FeatureCollection',
      features: ordered.map((r) => ({
        type: 'Feature',
        id: r.number,
        properties: { number: r.number, color: routeColor(r.number), selected: r.number === selected },
        geometry: { type: 'LineString', coordinates: r.line },
      })),
    };
  }, [routes, selected]);

  const points = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => {
    const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
    if (start) features.push({ type: 'Feature', id: 'start', properties: { kind: 'start' }, geometry: { type: 'Point', coordinates: [start.longitude, start.latitude] } });
    if (end) features.push({ type: 'Feature', id: 'end', properties: { kind: 'end' }, geometry: { type: 'Point', coordinates: [end.longitude, end.latitude] } });
    return { type: 'FeatureCollection', features };
  }, [start, end]);

  const bounds = useMemo(() => boundsOf(routes, [start, end]), [routes, start, end]);

  // Show everything once the map has loaded, and again whenever the routes or points change.
  useEffect(() => {
    if (!loaded || !bounds) return;
    if (bounds[0] === bounds[2] && bounds[1] === bounds[3]) {
      cameraRef.current?.flyTo({ center: [bounds[0], bounds[1]], zoom: 15, duration: 500 });
    } else {
      cameraRef.current?.fitBounds(bounds, { padding: { top: 40, bottom: 40, left: 40, right: 40 }, duration: 600 });
    }
  }, [loaded, bounds]);

  return (
    <View
      style={[styles.box, { height }]}
      onTouchStart={() => onTouchingChange?.(true)}
      onTouchEnd={() => onTouchingChange?.(false)}
      onTouchCancel={() => onTouchingChange?.(false)}
      testID="journey-map">
      <MapView
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE_URL}
        touchRotate={false}
        touchPitch={false}
        compass={false}
        logo={false}
        attributionPosition={{ bottom: 6, left: 6 }}
        onDidFinishLoadingMap={() => setLoaded(true)}
        onRegionDidChange={() => onTouchingChange?.(false)}>
        <Camera ref={cameraRef} initialViewState={{ center: start ? [start.longitude, start.latitude] : DEFAULT_CENTER, zoom: 13 }} />
        {showUser ? <NativeUserLocation /> : null}
        <GeoJSONSource
          id="journey-routes"
          data={lines}
          onPress={(event) => {
            const number = event.nativeEvent.features?.[0]?.properties?.number;
            if (typeof number === 'number') onRoutePress?.(number);
          }}>
          <Layer
            id="journey-route-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#0B1026', 'line-width': ['case', ['get', 'selected'], 10, 7], 'line-opacity': 0.9 }}
          />
          <Layer
            id="journey-route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': ['get', 'color'],
              'line-width': ['case', ['get', 'selected'], 6, 4],
              'line-opacity': ['case', ['get', 'selected'], 1, 0.55],
            }}
          />
        </GeoJSONSource>
        <GeoJSONSource id="journey-points" data={points}>
          <Layer
            id="journey-point"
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
    </View>
  );
}

/** [west, south, east, north] around the routes and points, or null if there's nothing to show. */
export function boundsOf(routes: Line[], points: (LatLon | null | undefined)[]): [number, number, number, number] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const add = (lon: number, lat: number) => {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  };
  routes.forEach((r) => r.line.forEach(([lon, lat]) => add(lon, lat)));
  points.forEach((p) => p && add(p.longitude, p.latitude));
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

const styles = StyleSheet.create({
  box: { borderRadius: theme.radii.lg, overflow: 'hidden', backgroundColor: theme.colors.surface },
});
