import Constants from 'expo-constants';
import { Appearance, Platform } from 'react-native';
import {
  AnalyticsBatch,
  AnalyticsContext,
  AnalyticsEvent,
  AnalyticsEventName,
  AnalyticsProps,
} from '@novel-route/shared';
import { isTestLab } from '../../modules/test-lab';
import { Db } from '../db/db';
import { isAnalyticsOn, nextBatch, queueEvent, queuedCount, removeEvents, startDay } from '../store/analytics';
import { getSeenHints } from '../store/hints';
import { API_URL, ApiError } from './librarySync';

/**
 * Usage statistics (docs/analytics.md): `track()` from anywhere, sent in batches by `flushEvents`.
 * Off in development builds and on Google Play's pre-launch test devices. Nothing is sent before
 * the "analytics" card has been seen, or while turned off.
 */

const REQUEST_TIMEOUT_MS = 15000;
/** A full batch is sent without waiting for the app to go to the background. */
const FLUSH_AT = 50;

const enabled = !__DEV__ && !isTestLab();

/** Random for this app run, in memory only: never stored, so runs can't be linked. */
const session = Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('');

let db: Db | null = null;
let location: AnalyticsContext['location'] = 'undetermined';
let flushing: Promise<void> | null = null;

/** Called once the database is open; events tracked before then are dropped. */
export function startAnalytics(database: Db) {
  db = database;
}

/** Kept current by the map screen, to go with each batch. */
export function setAnalyticsLocation(state: AnalyticsContext['location']) {
  location = state;
}

/** Record an event (fire and forget; never throws). */
export function track<N extends AnalyticsEventName>(name: N, props?: AnalyticsProps<N>, numbers?: Record<string, number>) {
  if (!enabled || !db) return;
  const now = Date.now();
  const event: AnalyticsEvent = { name, at: Math.floor(now / 60000) * 60000, session };
  if (props && Object.keys(props).length > 0) event.props = props as Record<string, string>;
  if (numbers) event.numbers = numbers;
  const database = db;
  queueEvent(database, event, now)
    .then(async () => { if ((await queuedCount(database)) >= FLUSH_AT) await flushEvents(database); })
    .catch(() => {});
}

/** On each app open: `app_open`, and on the first open of the day `day_start` with the return stats. */
export async function trackOpen(database: Db, start: 'cold' | 'warm', now = Date.now()) {
  if (!enabled) return;
  const day = await startDay(database, now);
  if (day) track('day_start', day.props as AnalyticsProps<'day_start'>, day.numbers);
  track('app_open', { start });
}

function context(): AnalyticsContext {
  return {
    appVersion: Constants.expoConfig?.version ?? '0.0.0',
    os: `${Platform.OS === 'ios' ? 'ios' : 'android'}-${parseInt(String(Platform.Version), 10) || 0}`,
    theme: Appearance.getColorScheme() === 'dark' ? 'dark' : 'light',
    location,
  };
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

/** Send what's queued, a batch at a time. A failure leaves the rest for next time. */
export function flushEvents(database: Db): Promise<void> {
  if (!enabled || !API_URL) return Promise.resolve();
  flushing ??= (async () => {
    try {
      const [on, hints] = await Promise.all([isAnalyticsOn(database), getSeenHints(database)]);
      if (!on || !hints.has('analytics')) return;
      for (;;) {
        const { ids, events } = await nextBatch(database);
        if (ids.length === 0) return;
        const body: AnalyticsBatch = { context: context(), events };
        const res = await fetchWithTimeout(`${API_URL}/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        // 400/413 won't succeed later either.
        if (res.ok || res.status === 400 || res.status === 413) await removeEvents(database, ids);
        else throw new ApiError('Events', res.status);
      }
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
