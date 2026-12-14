import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ANALYTICS_MAX_BODY_BYTES, ConfigResponse, isValidTile, ReportRequest, SightingsResponse } from '@novel-route/shared';
import { getHealth, getTileData, toApiLibrary, UpstreamError } from './cache';
import { checkIn, initMonitoring, reportError } from './monitoring';
import {
  addReport,
  countReportToday,
  DEFAULT_REPORT_ALERT_PER_DAY,
  DEFAULT_REPORT_DAILY_CAP,
  isReportDate,
  recentSightings,
  reportsToday,
} from './reports';
import { parseBatch, toDataPoint } from './events';
import { runSeeds } from './seeds';
import { buildSnapshot, readStoredSnapshot, refreshSnapshot, storeSnapshot } from './snapshot';
import { getLibrary } from './store';

export type Env = {
  DB: D1Database;
  /** Workers rate limiting binding (optional so local tests can run without it). */
  RATE_LIMITER?: RateLimit;
  /** A tighter limit for POST /v1/reports, each of which is a D1 write. */
  REPORT_LIMITER?: RateLimit;
  /** POST /v1/events: a batch from each app run, every 15 minutes at most. */
  EVENTS_LIMITER?: RateLimit;
  /** Workers Analytics Engine dataset for usage statistics (docs/analytics.md). Unset: events are dropped. */
  EVENTS?: AnalyticsEngineDataset;
  /** Reports in a day (UTC) that send an alert to Sentry; default DEFAULT_REPORT_ALERT_PER_DAY. */
  REPORT_ALERT_PER_DAY?: string;
  /** Reports accepted in a day (UTC) before the rest get a 429; default DEFAULT_REPORT_DAILY_CAP. */
  REPORT_DAILY_CAP?: string;
  MAP_STYLE_URL?: string;
  MIN_APP_VERSION?: string;
  MESSAGE?: string;
  /**
   * KV namespace holding the prebuilt snapshot (src/snapshot.ts). Optional so tests can run
   * without it; unset, every edge-cache miss builds the snapshot from D1.
   */
  SNAPSHOT?: KVNamespace;
  /** Sentry DSN for server errors and the seed cron monitor (a secret; docs/monitoring.md). Unset: off. */
  SENTRY_DSN?: string;
};

const app = new Hono<{ Bindings: Env }>();

app.use('*', async (c, next) => {
  initMonitoring(c.env.SENTRY_DSN);
  await next();
});

/**
 * The web map at novelroute.app/map reads these from the browser, so they answer that site's
 * cross-origin requests (and `wrangler dev` of apps/site). Before the rate limiter, so a 429
 * still reaches the page as a 429 rather than a CORS failure. Nothing else is opened up.
 */
export const WEB_ORIGINS = ['https://novelroute.app', 'http://localhost:8787', 'http://127.0.0.1:8787'];
const webCors = cors({ origin: WEB_ORIGINS, allowMethods: ['GET'], exposeHeaders: ['ETag'], maxAge: 86400 });
app.use('/v1/snapshot', webCors);
app.use('/v1/sightings', webCors);
// The website's usage statistics (apps/site/public/stats.js). It posts text/plain so browsers
// skip the preflight, but the OPTIONS answer is there for any that send one.
app.use('/v1/events', cors({ origin: WEB_ORIGINS, allowMethods: ['POST'], allowHeaders: ['Content-Type'], maxAge: 86400 }));

/** Per-client limit. Upstream calls are only ever triggered by tile staleness, never by a client directly. */
app.use('/v1/*', async (c, next) => {
  const key = c.req.header('CF-Connecting-IP') ?? 'unknown';
  if (c.env.RATE_LIMITER) {
    const { success } = await c.env.RATE_LIMITER.limit({ key });
    if (!success) return c.json({ error: 'Too many requests' }, 429);
  }
  await next();
});

/** Weak ETag over the response body, so unchanged responses can be a 304. */
async function etagFor(body: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `W/"${hex}"`;
}

/** Complete tiles are cached at the edge (per Cloudflare data centre) for this long. */
const EDGE_CACHE_SECONDS = 60 * 60;

app.get('/v1/tiles/:tile', async (c) => {
  const tile = c.req.param('tile').toLowerCase();
  if (!isValidTile(tile)) return c.json({ error: 'Invalid tile' }, 400);

  // The Workers Cache API (absent in tests). Only complete tiles are stored, so a cached
  // response is at most EDGE_CACHE_SECONDS behind the database and never hides a pending fill.
  const cache = typeof caches === 'undefined' ? null : caches.default;
  const cacheKey = new Request(new URL(`/v1/tiles/${tile}`, c.req.url).toString());
  let body: string;
  let etag: string;
  const hit = await cache?.match(cacheKey);
  if (hit) {
    body = await hit.text();
    etag = hit.headers.get('ETag') ?? (await etagFor(body));
  } else {
    const result = await getTileData(c.env.DB, tile, (task) => c.executionCtx.waitUntil(task));
    body = JSON.stringify(result);
    etag = await etagFor(body);
    if (cache && result.status === 'fresh') {
      const cached = new Response(body, {
        headers: { 'Content-Type': 'application/json', ETag: etag, 'Cache-Control': `public, max-age=${EDGE_CACHE_SECONDS}` },
      });
      c.executionCtx.waitUntil(cache.put(cacheKey, cached));
    }
  }

  if (c.req.header('If-None-Match') === etag) return c.body(null, 304, { ETag: etag });
  // The app keeps its own copy; tell intermediaries and the HTTP client not to.
  return c.body(body, 200, { 'Content-Type': 'application/json', ETag: etag, 'Cache-Control': 'no-cache' });
});

/** The snapshot is cached at the edge for this long, so each data centre reads KV a few times a day. */
const SNAPSHOT_CACHE_SECONDS = 6 * 60 * 60;

/**
 * Every library, for the app to start from (docs/server.md "Snapshot"). Tiles stay the way
 * freshness is checked; this just means the whole map is on the phone from the first launch.
 */
app.get('/v1/snapshot', async (c) => {
  const cache = typeof caches === 'undefined' ? null : caches.default;
  const cacheKey = new Request(new URL('/v1/snapshot', c.req.url).toString());
  const hit = await cache?.match(cacheKey);
  let etag = hit?.headers.get('ETag') ?? null;
  // Answer an unchanged client before touching the (large) body.
  if (etag && c.req.header('If-None-Match') === etag) return c.body(null, 304, { ETag: etag });

  let body: string;
  if (hit) {
    body = await hit.text();
  } else {
    // The copy the cron keeps in KV; built from D1 only when it's missing or too old.
    const now = Date.now();
    const kv = c.env.SNAPSHOT;
    let snapshot = kv ? await readStoredSnapshot(kv, now) : null;
    if (!snapshot) {
      snapshot = await buildSnapshot(c.env.DB, now);
      if (kv) {
        const built = snapshot;
        c.executionCtx.waitUntil(
          // Concurrent misses can race to write; the cron reports KV failures, so just log here.
          storeSnapshot(kv, c.env.DB, built).catch((err) => console.error('Snapshot store failed', err))
        );
      }
    }
    // Weak, like the tile ETags: Cloudflare would weaken a strong one when it compresses the body.
    etag = `W/"${snapshot.version}"`;
    if (c.req.header('If-None-Match') === etag) return c.body(null, 304, { ETag: etag });
    body = snapshot.body;
    if (cache) {
      const cached = new Response(body, {
        headers: { 'Content-Type': 'application/json', ETag: etag, 'Cache-Control': `public, max-age=${SNAPSHOT_CACHE_SECONDS}` },
      });
      c.executionCtx.waitUntil(cache.put(cacheKey, cached));
    }
  }
  // Cloudflare compresses it on the way out (about 1.6 MB of JSON, a few hundred KB sent).
  return c.body(body, 200, { 'Content-Type': 'application/json', ETag: etag!, 'Cache-Control': 'no-cache' });
});

/** Library IDs the server stores (Street Library posts); anything else can't exist. */
const LIBRARY_ID = /^sl:\d{1,12}$/;

app.get('/v1/libraries/:id', async (c) => {
  const id = c.req.param('id');
  if (!LIBRARY_ID.test(id)) return c.json({ error: 'Not found' }, 404);
  const row = await getLibrary(c.env.DB, id);
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json(toApiLibrary(row));
});

/**
 * One anonymous report that a library was seen or couldn't be found on a date. The body holds
 * the details (not the URL, which request logs keep). Stored only as per-library monthly counts.
 */
app.post('/v1/reports', async (c) => {
  if (c.env.REPORT_LIMITER) {
    const { success } = await c.env.REPORT_LIMITER.limit({ key: c.req.header('CF-Connecting-IP') ?? 'unknown' });
    if (!success) return c.json({ error: 'Too many requests' }, 429);
  }
  const report = (await c.req.json().catch(() => null)) as Partial<ReportRequest> | null;
  const { libraryId, kind, date } = report ?? {};
  if (
    typeof libraryId !== 'string' || !LIBRARY_ID.test(libraryId) ||
    (kind !== 'seen' && kind !== 'missing') ||
    typeof date !== 'string' || !isReportDate(date, Date.now())
  ) {
    return c.json({ error: 'Invalid report' }, 400);
  }
  // A daily ceiling, so fake reports from many addresses can't use up the day's D1 writes.
  const cap = Number(c.env.REPORT_DAILY_CAP) || DEFAULT_REPORT_DAILY_CAP;
  if ((await reportsToday(c.env.DB, Date.now())) >= cap) return c.json({ error: 'Too many requests' }, 429);
  const library = await getLibrary(c.env.DB, libraryId);
  if (!library || library.removed_at !== null) return c.json({ error: 'Not found' }, 404);
  await addReport(c.env.DB, libraryId, kind, date);
  // Far more reports than usual in a day suggests fake ones (docs/server.md "Fake reports").
  const threshold = Number(c.env.REPORT_ALERT_PER_DAY) || DEFAULT_REPORT_ALERT_PER_DAY;
  if ((await countReportToday(c.env.DB, Date.now())) === threshold) {
    c.executionCtx.waitUntil(reportError(new Error(`Unusual number of shared-visit reports today: ${threshold}`), { where: 'reports' }));
  }
  return c.body(null, 204);
});

/**
 * Usage statistics (docs/analytics.md): a batch of events from the app, written to Analytics
 * Engine. No ID, place or IP address is kept; events off the allowlist are dropped.
 */
app.post('/v1/events', async (c) => {
  if (c.env.EVENTS_LIMITER) {
    const { success } = await c.env.EVENTS_LIMITER.limit({ key: c.req.header('CF-Connecting-IP') ?? 'unknown' });
    if (!success) return c.json({ error: 'Too many requests' }, 429);
  }
  // Turn away an oversized body by its declared length before reading it.
  const declared = Number(c.req.header('Content-Length'));
  if (Number.isFinite(declared) && declared > ANALYTICS_MAX_BODY_BYTES) return c.json({ error: 'Too large' }, 413);
  const text = await c.req.text();
  if (text.length > ANALYTICS_MAX_BODY_BYTES) return c.json({ error: 'Too large' }, 413);
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* not JSON: rejected below */ }
  const batch = parseBatch(body, Date.now());
  if (!batch) return c.json({ error: 'Invalid batch' }, 400);
  for (const event of batch.events) c.env.EVENTS?.writeDataPoint(toDataPoint(event, batch.context));
  return c.body(null, 204);
});

/** Sightings change all day, but day-level dates don't need to be fresher than this. */
const SIGHTINGS_CACHE_SECONDS = 60 * 60;

/** When each library was last seen or couldn't be found, for the last year (the app checks daily). */
app.get('/v1/sightings', async (c) => {
  const cache = typeof caches === 'undefined' ? null : caches.default;
  const cacheKey = new Request(new URL('/v1/sightings', c.req.url).toString());
  const hit = await cache?.match(cacheKey);
  let body: string;
  if (hit) {
    body = await hit.text();
  } else {
    const response: SightingsResponse = { generatedAt: new Date().toISOString(), libraries: await recentSightings(c.env.DB, Date.now()) };
    body = JSON.stringify(response);
    if (cache) {
      const cached = new Response(body, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${SIGHTINGS_CACHE_SECONDS}` },
      });
      c.executionCtx.waitUntil(cache.put(cacheKey, cached));
    }
  }
  return c.body(body, 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
});

app.get('/v1/config', (c) => {
  const config: ConfigResponse = {
    mapStyleUrl: c.env.MAP_STYLE_URL || null,
    minAppVersion: c.env.MIN_APP_VERSION || null,
    message: c.env.MESSAGE || null,
  };
  return c.json(config);
});

/** For an uptime monitor: 503 when upstream calls keep failing or have stopped (cache.ts getHealth). */
app.get('/v1/health', async (c) => {
  const health = await getHealth(c.env.DB);
  return c.json(health, health.ok ? 200 : 503, { 'Cache-Control': 'no-store' });
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

// Database unavailable (e.g. D1 daily limits) or another failure: a JSON 503 the app can show.
app.onError(async (err, c) => {
  console.error('Request failed', err);
  await reportError(err, { where: 'request', request: { method: c.req.method, path: c.req.path } });
  return c.json({ error: 'Service temporarily unavailable' }, 503);
});

export default {
  fetch: app.fetch,
  /** Cron Trigger: keep the seed cities covered (see seeds.ts) and the stored snapshot current. */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    initMonitoring(env.SENTRY_DSN);
    ctx.waitUntil(seedRun(env.DB));
    if (env.SNAPSHOT) ctx.waitUntil(snapshotRun(env.DB, env.SNAPSHOT));
  },
} satisfies ExportedHandler<Env>;

/** A seed run with a Sentry check-in, so a missed or failing cron alerts (docs/monitoring.md). */
async function seedRun(db: D1Database) {
  const start = Date.now();
  let status: 'ok' | 'error' = 'ok';
  try {
    await runSeeds(db);
  } catch (err) {
    status = 'error';
    // Upstream failures are reported by fillAt once they persist; anything else (D1) now.
    if (!(err instanceof UpstreamError)) await reportError(err, { where: 'seeds' });
  }
  await checkIn(status, Date.now() - start);
}

/** Rebuild the stored snapshot when it's due (snapshot.ts). Failures go to Sentry. */
export async function snapshotRun(db: D1Database, kv: KVNamespace, now = Date.now()) {
  try {
    return await refreshSnapshot(db, kv, now);
  } catch (err) {
    await reportError(err, { where: 'snapshot' });
    return 'failed' as const;
  }
}

export { app };
