// Web map: every street library from the API's snapshot, the visitor's position (only if they
// ask), and the nearest libraries. No visit log, walks or accounts: that's the app.
// The position never leaves the browser; distances are worked out here.
// Mapbox GL JS loads before this script (map.html, from /vendor/mapbox-gl.js; see build.mjs).
import { distanceMeters, type AnalyticsEventName, type AnalyticsProps } from '@novel-route/shared';
import type mapboxglModule from 'mapbox-gl';
import type { GeoJSONSource, GeolocateControl, LngLatBoundsLike, Map as MapboxMap, Popup } from 'mapbox-gl';

type Library = { id: string; title: string; lat: number; lng: number; permalink: string | null };
type Position = { lat: number; lng: number };
/** A GET /v1/snapshot row: [id, title, latitude, longitude, excerpt, permalink, removed]. */
type SnapshotRow = [unknown, unknown, unknown, unknown, unknown, unknown, unknown];

const API = 'https://api.novelroute.app';
const NEAREST_COUNT = 10;
/** The whole of Australia, for a first visit with no position yet. */
const AUSTRALIA: LngLatBoundsLike = [[112.5, -44.0], [154.0, -10.0]];
const LOCATED_ZOOM = 14;

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const statusEl = $('status');
const listEl = $<HTMLOListElement>('nearest');
const locateRow = $('locate-row');

const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Animation length, or none for people who've asked their system for less motion. */
function ms(duration: number): number {
  return reduceMotion ? 0 : duration;
}

const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
const token = document.querySelector<HTMLMetaElement>('meta[name="mapbox-token"]')?.content || '';

let libraries: Library[] = [];
let userPosition: Position | null = null; // once the visitor shares it
let map: MapboxMap | null = null;
let geolocate: GeolocateControl | null = null;

/** Usage statistics (stats.ts), when it's loaded and allowed. */
function stat<N extends AnalyticsEventName>(name: N, props?: AnalyticsProps<N>): void {
  window.nrStats?.track(name, props);
}

function setStatus(text: string): void {
  statusEl.textContent = text;
  statusEl.hidden = !text;
}

// --- Distances: distanceMeters is the app's (packages/shared).
function formatDistance(meters: number): string {
  if (meters < 1000) return Math.max(10, Math.round(meters / 10) * 10) + ' m';
  const km = meters / 1000;
  return km < 9.95 ? km.toFixed(1) + ' km' : Math.round(km) + ' km';
}

function directionsUrl(lib: Library): string {
  return (
    'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' +
    encodeURIComponent(lib.lat.toFixed(6) + ',' + lib.lng.toFixed(6))
  );
}

// --- Library data.
async function loadLibraries(): Promise<void> {
  setStatus('Loading libraries…');
  const res = await fetch(API + '/v1/snapshot');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const snapshot = (await res.json()) as { libraries: SnapshotRow[] };
  libraries = [];
  for (const row of snapshot.libraries) {
    if (row[6]) continue; // gone from Street Library
    const lat = Number(row[2]);
    const lng = Number(row[3]);
    if (!isFinite(lat) || !isFinite(lng)) continue;
    const permalink = typeof row[5] === 'string' && /^https:\/\/streetlibrary\.org\.au\//.test(row[5]) ? row[5] : null;
    libraries.push({ id: String(row[0]), title: String(row[1] || 'Street library'), lat, lng, permalink });
  }
}

function toGeoJson(): GeoJSON.FeatureCollection<GeoJSON.Point, { index: number }> {
  return {
    type: 'FeatureCollection',
    features: libraries.map((lib, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: [lib.lng, lib.lat] },
      properties: { index },
    })),
  };
}

// --- Nearest list: to the visitor once located, otherwise to the middle of the map.
function nearestTo(lat: number, lng: number): { lib: Library; d: number }[] {
  return libraries
    .map((lib) => ({ lib, d: distanceMeters(lat, lng, lib.lat, lib.lng) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, NEAREST_COUNT);
}

function renderNearest(): void {
  if (!libraries.length || !map) return;
  let from = userPosition;
  const heading = $('panel-title');
  if (from) {
    heading.textContent = 'Street libraries near you';
  } else {
    const centre = map.getCenter();
    from = { lat: centre.lat, lng: centre.lng };
    // Zoomed right out, "nearest to the middle of the map" means nothing.
    if (map.getZoom() < 9) {
      heading.textContent = 'Street libraries near you';
      listEl.hidden = true;
      setStatus(libraries.length.toLocaleString('en-AU') + ' libraries on the map. Zoom in, or share your location to see the nearest.');
      return;
    }
    heading.textContent = 'Street libraries in this area';
  }
  setStatus('');
  listEl.textContent = '';
  for (const item of nearestTo(from.lat, from.lng)) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nearest-item';
    const name = document.createElement('span');
    name.className = 'nearest-name';
    name.textContent = item.lib.title;
    const dist = document.createElement('span');
    dist.className = 'nearest-distance';
    dist.textContent = formatDistance(item.d);
    button.setAttribute('aria-label', item.lib.title + ', ' + formatDistance(item.d) + ' away');
    button.appendChild(name);
    button.appendChild(dist);
    button.addEventListener('click', () => showLibrary(item.lib));
    li.appendChild(button);
    listEl.appendChild(li);
  }
  listEl.hidden = false;
}

// --- Library popup: built from DOM nodes, so a title can't inject markup.
let popup: Popup | null = null;

function popupContent(lib: Library): HTMLElement {
  const root = document.createElement('div');
  root.className = 'lib-popup';
  const title = document.createElement('h2');
  title.textContent = lib.title;
  root.appendChild(title);
  if (userPosition) {
    const dist = document.createElement('p');
    dist.className = 'lib-distance';
    dist.textContent = formatDistance(distanceMeters(userPosition.lat, userPosition.lng, lib.lat, lib.lng)) + ' away';
    root.appendChild(dist);
  }
  const links = document.createElement('p');
  links.className = 'lib-links';
  const directions = document.createElement('a');
  directions.href = directionsUrl(lib);
  directions.target = '_blank';
  directions.rel = 'noopener';
  directions.className = 'button';
  directions.textContent = 'Directions';
  directions.addEventListener('click', () => stat('web_directions'));
  links.appendChild(directions);
  if (lib.permalink) {
    const page = document.createElement('a');
    page.href = lib.permalink;
    page.target = '_blank';
    page.rel = 'noopener';
    page.className = 'button secondary';
    page.textContent = 'Street Library page';
    page.addEventListener('click', () => stat('web_street_library_page'));
    links.appendChild(page);
  }
  root.appendChild(links);
  return root;
}

function openPopup(mapboxgl: typeof mapboxglModule, lib: Library, focus?: boolean): void {
  if (!map) return;
  popup?.remove();
  // From the list, focus moves into the popup so keyboard and screen reader users land on it.
  popup = new mapboxgl.Popup({ offset: [0, -30], maxWidth: '300px', focusAfterOpen: !!focus })
    .setLngLat([lib.lng, lib.lat])
    .setDOMContent(popupContent(lib))
    .addTo(map);
}

let showLibrary: (lib: Library) => void = () => {};

// --- Panel fold (phones).
function setPanelOpen(open: boolean): void {
  $('panel').classList.toggle('folded', !open);
  $('panel-toggle').setAttribute('aria-expanded', String(open));
  $('panel-toggle').textContent = open ? 'Hide' : 'Show';
  map?.resize(); // on phones the map grows into the panel's space
}
$('panel-toggle').addEventListener('click', () => {
  setPanelOpen($('panel').classList.contains('folded'));
});

// --- Map.
function loadImage(m: MapboxMap, name: string, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    m.loadImage(url, (err, image) => {
      if (err || !image) return reject(err ?? new Error('No image: ' + url));
      if (!m.hasImage(name)) m.addImage(name, image, { pixelRatio: 2 });
      resolve();
    });
  });
}

function addLibraryLayers(mapboxgl: typeof mapboxglModule, m: MapboxMap): void {
  m.addSource('libraries', {
    type: 'geojson',
    data: toGeoJson(),
    cluster: true,
    // As the app (LibraryMap.tsx): group only markers that would overlap, up to street level.
    clusterRadius: 24,
    clusterMaxZoom: 15,
  });
  m.addLayer({
    id: 'library-clusters',
    type: 'symbol',
    source: 'libraries',
    filter: ['has', 'point_count'],
    layout: {
      'icon-image': dark ? 'cluster-dark' : 'cluster',
      'icon-size': ['step', ['get', 'point_count'], 0.6, 10, 0.65, 50, 0.7, 200, 0.75],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'text-field': ['get', 'point_count_abbreviated'],
      'text-size': 13,
      'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: { 'text-color': dark ? '#ece8de' : '#1d2721' },
  });
  m.addLayer({
    id: 'library-markers',
    type: 'symbol',
    source: 'libraries',
    filter: ['!', ['has', 'point_count']],
    layout: {
      'icon-image': 'marker',
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 16, 1],
    },
  });

  m.on('click', 'library-clusters', (e) => {
    const feature = e.features?.[0];
    if (!feature || feature.geometry.type !== 'Point') return;
    const center = feature.geometry.coordinates as [number, number];
    const source = m.getSource<GeoJSONSource>('libraries');
    source?.getClusterExpansionZoom(feature.properties?.cluster_id, (err, zoom) => {
      if (err || zoom == null) return;
      m.easeTo({ center, zoom, duration: ms(500) });
    });
  });
  m.on('click', 'library-markers', (e) => {
    const lib = libraries[e.features?.[0]?.properties?.index];
    if (lib) {
      openPopup(mapboxgl, lib);
      stat('web_library_opened', { from: 'map' });
    }
  });
  for (const layer of ['library-clusters', 'library-markers']) {
    m.on('mouseenter', layer, () => {
      m.getCanvas().style.cursor = 'pointer';
    });
    m.on('mouseleave', layer, () => {
      m.getCanvas().style.cursor = '';
    });
  }
}

function startMap(mapboxgl: typeof mapboxglModule): void {
  mapboxgl.accessToken = token;
  const m = new mapboxgl.Map({
    container: 'map',
    style: 'mapbox://styles/mapbox/standard',
    // Mapbox Standard set to stay out of the way of the markers, as in the app.
    config: {
      basemap: {
        theme: 'faded',
        lightPreset: dark ? 'night' : 'day',
        showPointOfInterestLabels: false,
        showTransitLabels: false,
        show3dObjects: false,
      },
    },
    bounds: AUSTRALIA,
    hash: 'view', // the view is kept in the address, so a link opens the same place
    maxPitch: 0,
    dragRotate: false,
    touchPitch: false,
    performanceMetricsCollection: false,
    // The panel covers the bottom-left corner on wide screens; the logo must stay visible.
    logoPosition: 'bottom-right',
    customAttribution: 'Libraries: <a href="https://streetlibrary.org.au/">Street Library Australia</a>',
  });
  map = m;
  m.touchZoomRotate.disableRotation();
  m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

  showLibrary = (lib) => {
    m.easeTo({ center: [lib.lng, lib.lat], zoom: Math.max(m.getZoom(), 16), duration: ms(600) });
    openPopup(mapboxgl, lib, true);
    stat('web_library_opened', { from: 'list' });
    // On a phone the panel covers the lower part of the map: fold it so the popup shows.
    if (window.matchMedia('(max-width: 720px)').matches) setPanelOpen(false);
  };

  const control = new mapboxgl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: true,
    showUserHeading: true,
    fitBoundsOptions: { maxZoom: LOCATED_ZOOM },
  });
  geolocate = control;
  m.addControl(control, 'top-right');
  control.on('geolocate', (pos: GeolocationPosition) => {
    const last = userPosition;
    userPosition = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    locateRow.hidden = true;
    if (!last) {
      stat('web_locate', { result: 'granted' });
      window.nrStats?.setLocation('granted');
    }
    // While following, refresh the list only after a real move, not every GPS jitter.
    if (!last || distanceMeters(last.lat, last.lng, userPosition.lat, userPosition.lng) > 50) renderNearest();
  });
  control.on('error', (err: GeolocationPositionError | undefined) => {
    locateRow.hidden = false;
    const denied = err?.code === 1;
    stat('web_locate', { result: denied ? 'denied' : 'error' });
    if (denied) window.nrStats?.setLocation('denied');
    setStatus(
      denied
        ? "Your browser didn't share your location. You can still search the map, or allow location for this site and try again."
        : "Couldn't find your location just now. Try again, or move the map to your area."
    );
  });

  const mapReady = new Promise<void>((resolve) => m.on('load', () => resolve()));
  const dataReady = loadLibraries();

  mapReady
    .then(() =>
      Promise.all([
        loadImage(m, 'marker', 'images/map/marker.png'),
        loadImage(m, 'cluster', 'images/map/cluster.png'),
        loadImage(m, 'cluster-dark', 'images/map/cluster-dark.png'),
      ])
    )
    .then(() => dataReady)
    .then(() => {
      addLibraryLayers(mapboxgl, m);
      stat('web_map_ready');
      locateRow.hidden = !!userPosition || !('geolocation' in navigator);
      renderNearest();
      m.on('moveend', () => {
        if (!userPosition) renderNearest();
      });
    })
    .catch((err: unknown) => {
      console.error(err);
      setStatus("Couldn't load the libraries. Check your connection and reload the page.");
    });
}

$('locate').addEventListener('click', () => {
  geolocate?.trigger();
});

const gl = window.mapboxgl;
if (!gl || !token) {
  setStatus("The map can't be shown right now. Please try again later.");
} else if (!gl.supported()) {
  setStatus("This browser can't show the map (it needs WebGL).");
} else {
  startMap(gl);
}
