import { distanceMeters } from '@novel-route/shared';
import { LatLng, Library } from '../types';

/**
 * Search in "Nearby libraries" (docs/ux.md "Search"). Places (suburbs, streets, addresses in
 * Australia) come from Mapbox's Geocoding API, sent only the text typed: never your position.
 * Libraries are matched by name on the phone, so that part works offline.
 *
 * Plain HTTP, so this file doesn't import the map library (only LibraryMap.tsx does).
 */

export type PlaceKind = 'suburb' | 'street' | 'address';

export type Place = {
  id: string;
  name: string;
  /** Where it is, e.g. "North Sydney NSW 2060". */
  context: string;
  /** The suburb it's in, e.g. "North Sydney" ("" for a suburb itself). */
  area: string;
  kind: PlaceKind;
  point: LatLng;
  /** How far in to zoom when it's picked. */
  zoom: number;
};

/** Typed text shorter than this isn't searched. */
export const MIN_QUERY_LENGTH = 3;
/** Wait this long after the last key press before asking Mapbox. */
export const PLACE_DEBOUNCE_MS = 300;
export const MAX_PLACES = 3;
/** Asked of Mapbox, so the nearest can be picked on the phone (the API's maximum). */
const PLACES_ASKED = 10;
export const MAX_LIBRARY_MATCHES = 5;

const GEOCODE_URL = 'https://api.mapbox.com/search/geocode/v6/forward';
const TIMEOUT_MS = 8000;
// Street and address show the whole 500 m ring on a phone (about 1.4 km across at zoom 15).
const ZOOM: Record<PlaceKind, number> = { suburb: 14, street: 15, address: 15 };

/** Thrown when places can't be searched: `offline` when the request didn't get through at all. */
export class PlaceSearchError extends Error {
  constructor(readonly offline: boolean) {
    super(offline ? 'Place search: no connection' : 'Place search failed');
  }
}

export function isSearchable(query: string): boolean {
  return query.trim().length >= MIN_QUERY_LENGTH;
}

type GeocodeFeature = {
  id?: string;
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mapbox_id?: string;
    feature_type?: string;
    name?: string;
    place_formatted?: string;
    coordinates?: { longitude?: number; latitude?: number };
  };
};

function kindOf(featureType: string | undefined): PlaceKind | null {
  switch (featureType) {
    case 'address':
      return 'address';
    case 'street':
      return 'street';
    case 'place':
    case 'locality':
    case 'neighborhood':
      return 'suburb';
    default:
      return null;
  }
}

const STATES: [string, string][] = [
  ['Australian Capital Territory', 'ACT'],
  ['New South Wales', 'NSW'],
  ['Northern Territory', 'NT'],
  ['Queensland', 'QLD'],
  ['South Australia', 'SA'],
  ['Tasmania', 'TAS'],
  ['Victoria', 'VIC'],
  ['Western Australia', 'WA'],
];

/**
 * Mapbox's "North Sydney New South Wales 2060, Australia" as `context` "North Sydney NSW 2060"
 * and `area` "North Sydney" (the suburb, or "" when there's only a state).
 */
export function shortenContext(placeFormatted: string): { context: string; area: string } {
  let text = placeFormatted.replace(/,?\s*Australia$/, '').trim();
  let state = '';
  let postcode = '';
  const code = text.match(/\s*(\d{4})$/);
  if (code) {
    postcode = code[1];
    text = text.slice(0, code.index).trim();
  }
  for (const [name, short] of STATES) {
    if (text === name || text.endsWith(` ${name}`) || text.endsWith(`, ${name}`)) {
      state = short;
      text = text.slice(0, text.length - name.length).replace(/[,\s]+$/, '');
      break;
    }
  }
  const area = text;
  return { context: [area, state, postcode].filter(Boolean).join(' '), area };
}

/** Turns a Geocoding API response into places (exported for tests). */
export function parsePlaces(body: unknown): Place[] {
  const features = (body as { features?: GeocodeFeature[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const places: Place[] = [];
  for (const feature of features) {
    const p = feature.properties ?? {};
    const kind = kindOf(p.feature_type);
    const longitude = p.coordinates?.longitude ?? feature.geometry?.coordinates?.[0];
    const latitude = p.coordinates?.latitude ?? feature.geometry?.coordinates?.[1];
    if (!kind || !p.name || typeof latitude !== 'number' || typeof longitude !== 'number') continue;
    const { context, area } = shortenContext(p.place_formatted ?? '');
    places.push({
      id: p.mapbox_id ?? feature.id ?? `${latitude},${longitude}`,
      name: p.name,
      context,
      area,
      kind,
      point: { latitude, longitude },
      zoom: ZOOM[kind],
    });
  }
  return places;
}

/**
 * Mapbox doesn't know where you are (it isn't told), so its order favours big places anywhere in
 * Australia. Keep its best match, then the nearest of the rest to `from` (the list's point).
 */
export function rankPlaces(places: Place[], from: LatLng, max = MAX_PLACES): Place[] {
  if (places.length <= 1) return places;
  const [best, ...rest] = places;
  const d = (p: Place) => distanceMeters(from.latitude, from.longitude, p.point.latitude, p.point.longitude);
  return [best, ...rest.sort((a, b) => d(a) - d(b))].slice(0, max);
}

/** Suburbs, streets and addresses in Australia matching the typed text, in Mapbox's order (see rankPlaces). */
export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
  token: string | undefined = process.env.EXPO_PUBLIC_MAPBOX_TOKEN,
  fetchImpl: typeof fetch = fetch
): Promise<Place[]> {
  if (!token) throw new PlaceSearchError(false);
  const params = new URLSearchParams({
    q: query.trim(),
    country: 'au',
    types: 'address,street,neighborhood,locality,place',
    language: 'en',
    autocomplete: 'true',
    limit: String(PLACES_ASKED),
    access_token: token,
  });
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  const abort = () => timeout.abort();
  signal?.addEventListener('abort', abort);
  let response: Response;
  try {
    response = await fetchImpl(`${GEOCODE_URL}?${params}`, { signal: timeout.signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new PlaceSearchError(true);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
  if (!response.ok) throw new PlaceSearchError(false);
  return parsePlaces(await response.json());
}

/** Lower case, without accents or punctuation, split into words. */
function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Libraries whose names match the typed text, nearest to `from` first: every typed word must
 * start a word of the name ("nutc" finds "May Gibbs' Nutcote", "gibbs nut" too).
 */
export function matchLibraries(libraries: Library[], query: string, from: LatLng, limit = MAX_LIBRARY_MATCHES): Library[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  return libraries
    .filter((library) => {
      const name = words(library.title);
      return typed.every((t) => name.some((w) => w.startsWith(t)));
    })
    .map((library) => ({ library, d: distanceMeters(from.latitude, from.longitude, library.latitude, library.longitude) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, limit)
    .map((m) => m.library);
}

/** For the card shown after picking a place: libraries within `radius` metres, and the nearest overall. */
export function librariesAround(libraries: Library[], point: LatLng, radius: number): { within: number; nearest: { library: Library; distance: number } | null } {
  let within = 0;
  let nearest: { library: Library; distance: number } | null = null;
  for (const library of libraries) {
    const distance = distanceMeters(point.latitude, point.longitude, library.latitude, library.longitude);
    if (distance <= radius) within++;
    if (!nearest || distance < nearest.distance) nearest = { library, distance };
  }
  return { within, nearest };
}
