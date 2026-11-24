import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Mapbox, {
  Camera,
  CircleLayer,
  FillLayer,
  Images,
  LineLayer,
  LocationPuck,
  MapView,
  MarkerView,
  ShapeSource,
  StyleImport,
  SymbolLayer,
  type MapState,
} from '@rnmapbox/maps';
import { TILE_PRECISION, geohashBounds, geohashCenter, geohashesForBounds, isInServiceArea } from '@novel-route/shared';
import { LatLng, Library, VisitSummary } from '../types';
import { freshnessFor } from '../store/freshness';
import { circleRing, GeoCircle } from '../geo/circles';
import { MAP_MARKER_IMAGES } from './markerImages';
import { usePalette } from '../ui/theme';

/**
 * The only module that imports the map library (docs/maps.md). Swapping map providers
 * should mean rewriting this file and nothing else.
 */

// Keeps the Data safety declaration simple: the SDK only fetches map data.
// On Android, changing telemetry creates a map internally, so it must wait for the token.
Mapbox.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '')
  .then(() => Mapbox.setTelemetryEnabled(false))
  .catch((err) => console.error('Mapbox setup failed:', err));

// Mapbox Standard, configured to stay out of the way of our markers (docs/ux.md).
const MAP_STYLE = 'mapbox://styles/mapbox/standard';
// Night lighting in dark mode (docs/ux.md "Dark mode").
const BASEMAP_CONFIG = {
  theme: 'faded',
  lightPreset: 'day',
  showPointOfInterestLabels: false,
  showTransitLabels: false,
  show3dObjects: false,
  show3dBuildings: false,
} as const;
const BASEMAP_CONFIG_NIGHT = { ...BASEMAP_CONFIG, lightPreset: 'night' } as const;

const FOLLOW_ZOOM = 16;
/** How long the camera must be still before the visible region is reported (and loaded). */
const REGION_SETTLE_MS = 400;
/** The "not loaded" veil updates at most this often while the camera moves. */
const VEIL_UPDATE_MS = 150;
/**
 * The veil covers this many view-widths beyond each edge, so ordinary drags move into area
 * that's already veiled (camera events reach JS a little behind the screen).
 */
const VEIL_PADDING = 1;
/** Skip the veil when the padded area spans more tiles than this. */
const MAX_VEIL_TILES = 2500;
const HOUR_MS = 60 * 60 * 1000;

export type MapBounds = { north: number; south: number; east: number; west: number };
export type MapRegion = { center: LatLng; zoom: number; bounds: MapBounds };

/**
 * A planned walk to draw. Stops are numbered circles in place of their markers (a tick once
 * visited); other libraries fade back. Legs already walked fade, the one to the next stop is
 * strongest, and straight-line legs (guesses, not footpaths) are dashed.
 *
 * While libraries are being picked on the map (`picking`), the picked ones are green ticks and
 * every other library stays at full strength, ready to be tapped.
 */
export type WalkOverlay = {
  legs: { path: [number, number][]; kind: 'streets' | 'straight'; state: 'done' | 'next' | 'later' }[];
  stops: { id: string; point: LatLng; number: number; state: 'done' | 'skipped' | 'next' | 'later' | 'picked' }[];
  picking?: boolean;
};

/** "Your circles" to draw (docs/ux.md). */
export type CirclesOverlay = { cleared: GeoCircle | null; reach: GeoCircle | null };

/** A place picked in search: a pin, with a faint ring for "libraries within" (docs/ux.md "Search"). */
export type SearchPin = { point: LatLng; radiusM: number };

export type LibraryMapHandle = {
  /** Fit the camera around the given points (e.g. the user and a library). */
  frame(points: LatLng[]): void;
  /** Zoom in or out around the current centre. */
  zoomTo(zoom: number): void;
  /** Move the camera to a point (e.g. a library picked from the list). */
  centerOn(point: LatLng, zoom: number): void;
  /** Move a point into view above `bottom` (a drawer's height), keeping the zoom. */
  reveal(point: LatLng, bottom: number): void;
};

type Props = {
  libraries: Library[];
  visitSummaries: Map<string, VisitSummary>;
  now: number;
  selectedId: string | null;
  /** Tiles whose libraries are on the device; every other tile in view gets a grey veil. */
  loadedTiles: Set<string>;
  /** Every library is on the device (a server snapshot), so nothing gets the veil. */
  allLoaded: boolean;
  walk: WalkOverlay | null;
  circles: CirclesOverlay | null;
  searchPin: SearchPin | null;
  initialCenter: LatLng;
  initialZoom: number;
  followUser: boolean;
  showUserLocation: boolean;
  /** Shows the heading beam on the location puck. */
  showHeading: boolean;
  /**
   * Space taken by overlays (status bar, bottom card). Used when framing points; it can change
   * as cards come and go without moving the map.
   */
  padding: { top: number; bottom: number };
  /** Fixed padding for follow mode, so the map doesn't jump when the bottom card changes. */
  followPadding: { top: number; bottom: number };
  /** Top inset for the Mapbox logo and attribution (kept clear of our own controls). */
  ornamentTop: number;
  onLibraryPress(id: string): void;
  onMapPress(): void;
  onRegionChange(region: MapRegion): void;
  onFollowUserChange(follow: boolean): void;
};

const LibraryMap = forwardRef<LibraryMapHandle, Props>(function LibraryMap(
  {
    libraries,
    visitSummaries,
    now,
    selectedId,
    loadedTiles,
    allLoaded,
    walk,
    circles,
    searchPin,
    initialCenter,
    initialZoom,
    followUser,
    showUserLocation,
    showHeading,
    padding,
    followPadding,
    ornamentTop,
    onLibraryPress,
    onMapPress,
    onRegionChange,
    onFollowUserChange,
  },
  ref
) {
  const colors = usePalette();
  const cameraRef = useRef<React.ElementRef<typeof Camera>>(null);
  const sourceRef = useRef<ShapeSource>(null);

  useImperativeHandle(ref, () => ({
    frame(points: LatLng[]) {
      if (points.length === 0) return;
      onFollowUserChange(false);
      const lats = points.map((p) => p.latitude);
      const lngs = points.map((p) => p.longitude);
      // Leaving follow mode re-renders the Camera, which would cancel an animation started now.
      setTimeout(() => {
        cameraRef.current?.fitBounds(
          [Math.max(...lngs), Math.max(...lats)],
          [Math.min(...lngs), Math.min(...lats)],
          [padding.top + 60, 60, padding.bottom + 40, 60],
          600
        );
      }, 50);
    },
    zoomTo(zoom: number) {
      cameraRef.current?.zoomTo(zoom, 500);
    },
    centerOn(point: LatLng, zoom: number) {
      onFollowUserChange(false);
      setTimeout(() => {
        cameraRef.current?.setCamera({
          centerCoordinate: [point.longitude, point.latitude],
          zoomLevel: zoom,
          padding: { paddingTop: padding.top, paddingBottom: padding.bottom + 120, paddingLeft: 0, paddingRight: 0 },
          animationDuration: 600,
        });
      }, 50);
    },
    reveal(point: LatLng, bottom: number) {
      onFollowUserChange(false);
      setTimeout(() => {
        cameraRef.current?.setCamera({
          centerCoordinate: [point.longitude, point.latitude],
          padding: { paddingTop: padding.top, paddingBottom: bottom, paddingLeft: 0, paddingRight: 0 },
          animationDuration: 400,
        });
      }, 50);
    },
  }));

  // The starting view can arrive after the map is up (a saved view read from the database): jump to it.
  const firstStartRef = useRef(true);
  useEffect(() => {
    if (firstStartRef.current) {
      firstStartRef.current = false;
      return;
    }
    cameraRef.current?.setCamera({
      centerCoordinate: [initialCenter.longitude, initialCenter.latitude],
      zoomLevel: initialZoom,
      animationDuration: 0,
    });
  }, [initialCenter, initialZoom]);

  const walkStopIds = useMemo(() => new Set(walk?.stops.map((st) => st.id) ?? []), [walk]);

  // The whole country can be thousands of markers, so the shape is only rebuilt when libraries or
  // visits change, or hourly for freshness (its steps are days apart). Selection is a style
  // expression rather than a feature property, so tapping a marker doesn't rebuild it.
  const freshnessHour = Math.floor(now / HOUR_MS);
  const shape = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: libraries.flatMap((lib) => {
        const freshness = freshnessFor(visitSummaries.get(lib.id), freshnessHour * HOUR_MS);
        // A walk's stops are drawn as numbered circles instead.
        if (walkStopIds.has(lib.id)) return [];
        return {
          type: 'Feature',
          id: lib.id,
          geometry: { type: 'Point', coordinates: [lib.longitude, lib.latitude] },
          properties: {
            id: lib.id,
            icon: `marker-${freshness}`,
            unvisited: freshness === 'never' ? 1 : 0,
          },
        } as GeoJSON.Feature<GeoJSON.Point>;
      }),
    }),
    [libraries, visitSummaries, freshnessHour, walkStopIds]
  );

  const walkLines = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: (walk?.legs ?? [])
        .filter((leg) => leg.path.length >= 2)
        .map((leg, i) => ({
          type: 'Feature',
          id: `walk-${i}`,
          properties: { kind: leg.kind, state: leg.state },
          geometry: { type: 'LineString', coordinates: leg.path },
        })),
    }),
    [walk]
  );
  const walkStops = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: (walk?.stops ?? []).map((stop) => ({
        type: 'Feature',
        id: `stop-${stop.id}`,
        properties: { id: stop.id, label: stop.state === 'done' || stop.state === 'picked' ? '✓' : String(stop.number), state: stop.state },
        geometry: { type: 'Point', coordinates: [stop.point.longitude, stop.point.latitude] },
      })),
    }),
    [walk]
  );

  const circleShapes = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon>>(
    () => ({
      type: 'FeatureCollection',
      features: (['reach', 'cleared'] as const).flatMap((kind) => {
        const circle = circles?.[kind];
        if (!circle) return [];
        return [{
          type: 'Feature',
          id: `circle-${kind}`,
          properties: { kind },
          geometry: { type: 'Polygon', coordinates: [circleRing(circle)] },
        } as GeoJSON.Feature<GeoJSON.Polygon>];
      }),
    }),
    [circles]
  );

  const searchRing = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon>>(
    () => ({
      type: 'FeatureCollection',
      features: searchPin
        ? [{
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [circleRing({ center: searchPin.point, radiusM: searchPin.radiusM, libraries: 0 })] },
        }]
        : [],
    }),
    [searchPin]
  );

  // The veil follows the camera (throttled) and extends a full view beyond every edge, so an
  // unloaded area is already grey as it scrolls into view rather than after the map settles.
  const [veilBounds, setVeilBounds] = useState<MapBounds | null>(null);
  const lastVeilUpdateRef = useRef(0);
  const updateVeilBounds = (state: MapState, force = false) => {
    const now = Date.now();
    if (!force && now - lastVeilUpdateRef.current < VEIL_UPDATE_MS) return;
    lastVeilUpdateRef.current = now;
    const { ne, sw } = state.properties.bounds;
    const padLat = (ne[1] - sw[1]) * VEIL_PADDING;
    const padLng = (ne[0] - sw[0]) * VEIL_PADDING;
    setVeilBounds({ north: ne[1] + padLat, south: sw[1] - padLat, east: ne[0] + padLng, west: sw[0] - padLng });
  };

  const unloadedTiles = useMemo(() => {
    if (!veilBounds || allLoaded) return [];
    // Empty when zoomed so far out that the area spans more tiles than is worth drawing.
    return geohashesForBounds(veilBounds, TILE_PRECISION, MAX_VEIL_TILES).filter((tile) => {
      if (loadedTiles.has(tile)) return false;
      const c = geohashCenter(tile);
      return isInServiceArea(c.latitude, c.longitude);
    });
  }, [veilBounds, loadedTiles, allLoaded]);

  const veil = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon>>(
    () => ({
      type: 'FeatureCollection',
      features: unloadedTiles.map((tile) => {
        const b = geohashBounds(tile);
        return {
          type: 'Feature',
          id: tile,
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [[[b.west, b.south], [b.east, b.south], [b.east, b.north], [b.west, b.north], [b.west, b.south]]],
          },
        };
      }),
    }),
    [unloadedTiles]
  );

  const isSelected = ['==', ['get', 'id'], selectedId ?? ''];

  const handlePress = async (event: { features: GeoJSON.Feature[] }) => {
    const feature = event.features[0];
    if (!feature) return;

    if (feature.properties?.cluster) {
      const zoom = await sourceRef.current?.getClusterExpansionZoom(feature).catch(() => undefined);
      if (zoom === undefined) return;
      const coordinates = (feature.geometry as GeoJSON.Point).coordinates;
      onFollowUserChange(false);
      cameraRef.current?.setCamera({ centerCoordinate: coordinates, zoomLevel: zoom, animationDuration: 500 });
      return;
    }

    const id = feature.properties?.id;
    if (typeof id === 'string') onLibraryPress(id);
  };

  // Report the region once the camera has been still for a moment. Driven by onCameraChanged
  // because onMapIdle never fires after user gestures on Android (@rnmapbox/maps 10.3, Mapbox v11).
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCameraRef = useRef<MapState | null>(null);
  const scheduleRegionReport = (state: MapState) => {
    updateVeilBounds(state);
    lastCameraRef.current = state;
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      if (lastCameraRef.current) {
        updateVeilBounds(lastCameraRef.current, true);
        handleMapIdle(lastCameraRef.current);
      }
    }, REGION_SETTLE_MS);
  };

  const handleMapIdle = (state: MapState) => {
    const [longitude, latitude] = state.properties.center;
    const { ne, sw } = state.properties.bounds;
    onRegionChange({
      center: { latitude, longitude },
      zoom: state.properties.zoom,
      bounds: { north: ne[1], east: ne[0], south: sw[1], west: sw[0] },
    });
  };

  return (
    <MapView
      style={styles.map}
      styleURL={MAP_STYLE}
      scaleBarEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      compassEnabled={false}
      logoPosition={{ top: ornamentTop, left: 8 }}
      attributionPosition={{ top: ornamentTop, left: 92 }}
      onCameraChanged={scheduleRegionReport}
      onDidFinishLoadingStyle={() => {
        // Mapbox Standard carries its own default camera, which replaces Camera.defaultSettings
        // when the style loads. Re-apply our starting view unless we're following the user.
        if (followUser && showUserLocation) return;
        cameraRef.current?.setCamera({
          centerCoordinate: [initialCenter.longitude, initialCenter.latitude],
          zoomLevel: initialZoom,
          animationDuration: 0,
        });
      }}
      onPress={onMapPress}
    >
      <StyleImport id="basemap" existing config={colors.dark ? BASEMAP_CONFIG_NIGHT : BASEMAP_CONFIG} />
      <Images images={MAP_MARKER_IMAGES} />

      <Camera
        ref={cameraRef}
        defaultSettings={{
          centerCoordinate: [initialCenter.longitude, initialCenter.latitude],
          zoomLevel: initialZoom,
        }}
        followUserLocation={followUser && showUserLocation}
        followZoomLevel={FOLLOW_ZOOM}
        followPadding={{ paddingTop: followPadding.top, paddingBottom: followPadding.bottom }}
        onUserTrackingModeChange={(event) => {
          if (!event.nativeEvent.payload.followUserLocation) onFollowUserChange(false);
        }}
      />

      {showUserLocation && (
        <LocationPuck
          puckBearingEnabled={showHeading}
          puckBearing="heading"
          pulsing={{ isEnabled: true, color: colors.blue }}
        />
      )}

      {/* Grey veil over areas whose libraries haven't loaded (beneath the library markers). */}
      <ShapeSource id="unloaded-tiles" shape={veil}>
        <FillLayer
          id="unloaded-tiles-fill"
          style={{ fillColor: colors.inkSoft, fillOpacity: 0.16, fillAntialias: false }}
        />
      </ShapeSource>

      {/* "Your circles": reach (dashed outline) and cleared (filled), beneath the markers. */}
      <ShapeSource id="visit-circles" shape={circleShapes}>
        <FillLayer
          id="visit-circles-fill"
          filter={['==', ['get', 'kind'], 'cleared']}
          style={{ fillColor: colors.green, fillOpacity: 0.16 }}
        />
        <LineLayer
          id="visit-circles-cleared-line"
          filter={['==', ['get', 'kind'], 'cleared']}
          style={{ lineColor: colors.green, lineWidth: 2.5 }}
        />
        <LineLayer
          id="visit-circles-reach-line"
          filter={['==', ['get', 'kind'], 'reach']}
          style={{ lineColor: colors.green, lineWidth: 2.5, lineDasharray: [3, 2] }}
        />
      </ShapeSource>

      {/* The searched-for place's ring, beneath the markers. */}
      <ShapeSource id="search-ring" shape={searchRing}>
        <FillLayer id="search-ring-fill" style={{ fillColor: colors.blue, fillOpacity: 0.06 }} />
        <LineLayer id="search-ring-line" style={{ lineColor: colors.blue, lineOpacity: 0.6, lineWidth: 2, lineDasharray: [3, 2] }} />
      </ShapeSource>

      {/* A planned walk's route, beneath the markers. */}
      <ShapeSource id="walk-route" shape={walkLines}>
        <LineLayer
          id="walk-route-streets"
          filter={['==', ['get', 'kind'], 'streets']}
          style={{
            lineColor: colors.green,
            lineWidth: ['case', ['==', ['get', 'state'], 'next'], 5, 4],
            lineOpacity: ['case', ['==', ['get', 'state'], 'done'], 0.3, 0.85],
            lineJoin: 'round',
            lineCap: 'round',
          }}
        />
        <LineLayer
          id="walk-route-straight"
          filter={['==', ['get', 'kind'], 'straight']}
          style={{
            lineColor: colors.green,
            lineWidth: 3,
            lineOpacity: ['case', ['==', ['get', 'state'], 'done'], 0.3, 0.8],
            lineDasharray: [2, 1.5],
            lineJoin: 'round',
          }}
        />
      </ShapeSource>

      {/* Clusters (white rings with a count) look like walk stop numbers, so a walk turns them off
          (and picking stops on the map needs every library tappable).
          Clustering can't change on a live source, hence the key. */}
      <ShapeSource
        key={walk ? 'libraries-unclustered' : 'libraries'}
        id="libraries"
        ref={sourceRef}
        shape={shape}
        cluster={!walk}
        // Only libraries whose markers would overlap (about 18 dp wide zoomed out, plus a little so
        // badges don't pile up) are grouped, at any zoom up to street level; from 16 every library
        // is its own marker.
        clusterRadius={24}
        clusterMaxZoomLevel={15}
        clusterProperties={{ unvisited: ['+', ['get', 'unvisited']] }}
        onPress={handlePress}
        // Larger than the marker: 44 dp is about a fingertip (the marker art is smaller).
        hitbox={{ width: 44, height: 52 }}
      >
        {/* The ring shows the share visited, in eighths rounded down (all green only when every
            library in the group is visited). */}
        <SymbolLayer
          id="library-clusters"
          filter={['has', 'point_count']}
          style={{
            iconImage: [
              'concat',
              colors.clusterImage,
              ['to-string', ['floor', ['/', ['*', 8, ['-', ['get', 'point_count'], ['get', 'unvisited']]], ['get', 'point_count']]]],
            ],
            // 32 to 40 dp: bigger badges would overlap their neighbours at the grouping distance.
            iconSize: ['step', ['get', 'point_count'], 0.6, 10, 0.65, 50, 0.7, 200, 0.75],
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
          }}
        />
        <SymbolLayer
          id="library-cluster-count"
          filter={['has', 'point_count']}
          style={{
            textField: ['get', 'point_count_abbreviated'],
            textSize: 13,
            textColor: colors.ink,
            textFont: ['DIN Pro Bold', 'Arial Unicode MS Bold'],
            textAllowOverlap: true,
            textIgnorePlacement: true,
          }}
        />
        <SymbolLayer
          id="library-markers"
          filter={['!', ['has', 'point_count']]}
          style={{
            iconImage: ['get', 'icon'],
            iconAnchor: 'bottom',
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
            symbolSortKey: ['case', isSelected, 1, 0],
            // During a walk, libraries that aren't stops fade back (still there to discover).
            iconOpacity: walk && !walk.picking ? 0.45 : 1,
            // Zoom expressions must be top-level, so the selected scale goes inside each stop.
            iconSize: [
              'interpolate', ['linear'], ['zoom'],
              12, ['case', isSelected, 0.95, 0.7],
              16, ['case', isSelected, 1.35, 1],
            ],
          }}
        />
      </ShapeSource>

      {/* Walk stops: numbered circles in place of their markers (a tick once visited). */}
      <ShapeSource
        id="walk-stops"
        shape={walkStops}
        hitbox={{ width: 44, height: 44 }}
        onPress={(event: { features: GeoJSON.Feature[] }) => {
          const id = event.features[0]?.properties?.id;
          if (typeof id === 'string') onLibraryPress(id);
        }}
      >
        <CircleLayer
          id="walk-stop-badges"
          style={{
            circleColor: ['match', ['get', 'state'], 'done', colors.surface, 'skipped', colors.dark ? colors.grab : '#c9cfc9', colors.green],
            circleRadius: ['case', ['==', ['get', 'state'], 'next'], 14, 12],
            circleStrokeColor: ['match', ['get', 'state'], 'done', colors.green, colors.surface],
            circleStrokeWidth: ['match', ['get', 'state'], 'done', 2.5, 2],
          }}
        />
        <SymbolLayer
          id="walk-stop-numbers"
          style={{
            textField: ['get', 'label'],
            textSize: ['case', ['==', ['get', 'state'], 'next'], 14, 12],
            textColor: ['match', ['get', 'state'], 'done', colors.link, 'skipped', colors.inkSoft, colors.onGreen],
            textFont: ['DIN Pro Bold', 'Arial Unicode MS Bold'],
            textAllowOverlap: true,
            textIgnorePlacement: true,
          }}
        />
      </ShapeSource>

      {searchPin && (
        <MarkerView coordinate={[searchPin.point.longitude, searchPin.point.latitude]} anchor={{ x: 0.5, y: 0.92 }} allowOverlap>
          <View pointerEvents="none">
            <Ionicons name="location" size={38} color={colors.blue} />
          </View>
        </MarkerView>
      )}
    </MapView>
  );
});

// Memoised: the map screen re-renders on every GPS fix and compass reading, the map rarely needs to.
export default React.memo(LibraryMap);

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
});
