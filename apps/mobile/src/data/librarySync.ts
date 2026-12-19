import {
  encodeGeohash,
  fetchLibrariesWithAutoNonce,
  geohashCenter,
  isInServiceArea,
  MAX_TILES_PER_VIEW,
  SnapshotResponse,
  TILE_PRECISION,
  TileResponse,
} from '@novel-route/shared';
import { Db } from '../db/db';
import { reportOnce } from '../monitoring/sentry';
import { countChangedLibraries, getTileFetchedAt, importSnapshot, setTileFetchedAt, upsertLibraries } from '../store/libraryStore';
import { getKv, KV_KEYS, setKv } from '../store/kv';

/**
 * Keeps the local library cache fresh, one precision-4 tile (~39 x 20 km) at a time.
 *
 * With EXPO_PUBLIC_API_URL set (production), each stale tile is one request to the Novel Route
 * server (docs/server.md), which owns upstream caching and rate limiting and caches complete
 * tiles at the edge. Without it (development), the app calls the Street Library endpoint
 * directly at the tile's centre, one tile per call; in dense cities that one call doesn't reach
 * the whole tile, which is acceptable for development only.
 */

export const API_URL = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || null;
const REQUEST_TIMEOUT_MS = 15000;
/** Tile requests in flight at once. */
const MAX_PARALLEL_REQUESTS = 6;

export const TILE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** The Novel Route API answered with an error status (as opposed to not answering). */
export class ApiError extends Error {
  constructor(what: string, readonly status: number) {
    super(`${what} failed: HTTP ${status}`);
    this.name = 'ApiError';
  }
}

/**
 * A response body that stopped early: empty, or JSON cut off part way. That's the connection
 * dropping mid-download (e.g. Android cutting off a backgrounded app, NOVEL-ROUTE-MOBILE-8), not
 * a server bug, so it's treated like any other connection problem.
 */
export class CutOffBodyError extends Error {
  constructor(what: string) {
    super(`${what} body was cut off`);
    this.name = 'CutOffBodyError';
  }
}

/**
 * Parse a JSON object body. An empty or cut-off one throws CutOffBodyError; anything else that
 * won't parse (a complete but malformed body) throws the parse error as before.
 */
export async function readJsonObject<T>(res: Response, what: string): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    if (!text.trimEnd().endsWith('}')) throw new CutOffBodyError(what);
    throw err;
  }
}

/**
 * No connection or no answer in time: normal on a phone, so not reported. Anything else (an
 * error status, a malformed body, a database failure) goes to Sentry once per run (reportOnce).
 */
export function isConnectionError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'AbortError' ||
    err.name === 'CutOffBodyError' ||
    (err instanceof TypeError && /network request failed/i.test(err.message)) ||
    // Expo's fetch rejects every network failure (offline, DNS, reset, cancelled, our own timeout
    // aborting it) as "fetch failed: …"; error statuses come back as responses, not rejections.
    err.message.startsWith('fetch failed')
  );
}

export function tileFor(latitude: number, longitude: number): string {
  return encodeGeohash(latitude, longitude, TILE_PRECISION);
}

export async function isTileStale(db: Db, tile: string, now: number): Promise<boolean> {
  const fetchedAt = await getTileFetchedAt(db, tile);
  return fetchedAt === null || now - fetchedAt >= TILE_MAX_AGE_MS;
}

export type RefreshResult = {
  /** New library data was stored. */
  updated: boolean;
  /** Tiles the server hasn't finished filling yet (e.g. upstream busy); worth retrying shortly. */
  pending: string[];
  /** Tiles whose request failed (offline, server error). */
  failed: string[];
};

/**
 * Refresh whichever of `tiles` are missing or older than TILE_MAX_AGE_MS. Tiles outside
 * Australia/NZ are skipped. In direct (development) mode only the first stale tile is fetched,
 * since each one costs an upstream call.
 */
export async function refreshTiles(db: Db, tiles: string[], now = Date.now()): Promise<RefreshResult> {
  const stale: string[] = [];
  for (const tile of tiles) {
    const center = geohashCenter(tile);
    if (!isInServiceArea(center.latitude, center.longitude)) continue;
    if (await isTileStale(db, tile, now)) stale.push(tile);
  }
  if (stale.length === 0) return { updated: false, pending: [], failed: [] };
  // Calling Street Library from every phone is only acceptable in development (CLAUDE.md).
  if (!API_URL && !__DEV__) throw new Error('EXPO_PUBLIC_API_URL is missing from this release build');

  return API_URL
    ? refreshFromServer(db, stale.slice(0, MAX_TILES_PER_VIEW), now)
    : refreshFromStreetLibrary(db, stale[0], now);
}

async function fetchTile(tile: string): Promise<TileResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/v1/tiles/${tile}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new ApiError('Tile request', res.status);
    return await readJsonObject<TileResponse>(res, 'Tile response');
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshFromServer(db: Db, tiles: string[], now: number): Promise<RefreshResult> {
  let updated = false;
  const pending: string[] = [];
  const failed: string[] = [];

  const queue = [...tiles];
  const worker = async () => {
    for (let tile = queue.shift(); tile; tile = queue.shift()) {
      let body: TileResponse;
      try {
        body = await fetchTile(tile);
      } catch (err: any) {
        console.warn('Tile request failed:', err?.message); // no tile: it's a location
        if (!isConnectionError(err)) reportOnce(err);
        failed.push(tile);
        continue;
      }
      // Only redraw the map for real changes (a pending tile is re-requested every few seconds).
      if (!updated && (await countChangedLibraries(db, body.libraries)) > 0) updated = true;
      // Requests run in parallel; the Db makes the writes take turns.
      await db.withTransactionAsync(async (tx) => {
        await upsertLibraries(tx, body.libraries.filter((l) => !l.removed), now);
        await upsertLibraries(tx, body.libraries.filter((l) => l.removed), now, { removed: true });
        // A pending tile's libraries so far are shown, but it stays stale so it's re-requested.
        if (body.status !== 'pending') await setTileFetchedAt(tx, tile, now);
      });
      if (body.status === 'pending') pending.push(tile);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_REQUESTS, tiles.length) }, worker));

  return { updated, pending, failed };
}

/** The server is asked for a newer snapshot at most this often. */
export const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** After a server error (not a connection problem), wait this long before asking again. */
export const SNAPSHOT_RETRY_MS = 60 * 60 * 1000;
/** A few hundred KB compressed, so allow for a slow connection. */
const SNAPSHOT_TIMEOUT_MS = 60000;

/** True once a server snapshot is on the device: every area then has libraries to show. */
export async function hasSnapshot(db: Db): Promise<boolean> {
  return (await getKv(db, KV_KEYS.snapshotVersion)) !== null;
}

/**
 * Download every library the server knows (GET /v1/snapshot), at most once a day and only if it
 * changed (ETag), so the whole map is on the device without waiting for tiles. Tiles are still
 * refreshed as they're viewed; that's what keeps the server (and so the snapshot) up to date.
 * Returns true if new library data was stored. Server mode only. Aborting `signal` cancels the
 * download (the app going to the background).
 */
export async function refreshSnapshot(db: Db, now = Date.now(), signal?: AbortSignal): Promise<boolean> {
  if (!API_URL) return false;
  const [version, checkedAt, retryAt] = await Promise.all([
    getKv(db, KV_KEYS.snapshotVersion),
    getKv(db, KV_KEYS.snapshotCheckedAt),
    getKv(db, KV_KEYS.snapshotRetryAt),
  ]);
  if (version !== null && checkedAt !== null && now - Number(checkedAt) < SNAPSHOT_MAX_AGE_MS) return false;
  if (retryAt !== null && now < Number(retryAt)) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SNAPSHOT_TIMEOUT_MS);
  const cancel = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', cancel);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/snapshot`, {
      headers: { Accept: 'application/json', ...(version ? { 'If-None-Match': version } : {}) },
      signal: controller.signal,
    });
    if (res.status === 304) {
      await setKv(db, KV_KEYS.snapshotCheckedAt, String(now));
      return false;
    }
    if (!res.ok) throw new ApiError('Snapshot request', res.status);
    const body = await readJsonObject<SnapshotResponse>(res, 'Snapshot');
    await db.withTransactionAsync(async (tx) => {
      await importSnapshot(tx, body.libraries, Date.parse(body.generatedAt) || now);
      await setKv(tx, KV_KEYS.snapshotVersion, res.headers.get('ETag') ?? `W/"${body.version}"`);
      await setKv(tx, KV_KEYS.snapshotCheckedAt, String(now));
    });
    return true;
  } catch (err) {
    // Offline: try again next time. A server error: not on every resume.
    if (!isConnectionError(err)) await setKv(db, KV_KEYS.snapshotRetryAt, String(now + SNAPSHOT_RETRY_MS));
    throw err;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

async function refreshFromStreetLibrary(db: Db, tile: string, now: number): Promise<RefreshResult> {
  const center = geohashCenter(tile);
  const cachedNonce = await getKv(db, KV_KEYS.nonce);
  const result = await fetchLibrariesWithAutoNonce({
    lat: center.latitude,
    lng: center.longitude,
    cachedNonce: cachedNonce ?? undefined,
  });

  await db.withTransactionAsync(async (tx) => {
    await upsertLibraries(tx, result.libraries, now);
    await setTileFetchedAt(tx, tile, now);
    await setKv(tx, KV_KEYS.nonce, result.nonce);
  });
  return { updated: true, pending: [], failed: [] };
}
