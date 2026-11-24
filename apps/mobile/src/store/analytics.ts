import { ANALYTICS_MAX_AGE_MS, ANALYTICS_MAX_BATCH, AnalyticsEvent, dayBucket } from '@novel-route/shared';
import { Db } from '../db/db';
import { localDayNumber } from './freshness';
import { getKv, KV_KEYS, setKv } from './kv';
import { localDateKey } from './nearby';

/**
 * Usage statistics (docs/analytics.md): events queued on the phone, sent in batches by
 * data/analytics.ts. No ID, place or free text ever goes in (the shared allowlist enforces it).
 */

/** The queue never grows past this; the oldest events go first. */
export const MAX_QUEUED = 500;
/** Days of opens kept for the return stats. */
const DAYS_KEPT = 30;

/** On unless turned off ("Turn off" on the card, or the switch in My visits). */
export async function isAnalyticsOn(db: Db): Promise<boolean> {
  return (await getKv(db, KV_KEYS.analytics)) !== '0';
}

/** Turning it off drops everything not sent yet, and the days kept for the return stats. */
export async function setAnalyticsOn(db: Db, on: boolean): Promise<void> {
  await setKv(db, KV_KEYS.analytics, on ? '1' : '0');
  if (!on) {
    await db.runAsync('DELETE FROM analytics_queue', []);
    await db.runAsync('DELETE FROM kv WHERE key IN (?, ?)', [KV_KEYS.analyticsDays, KV_KEYS.analyticsFirstDay]);
  }
}

export async function queueEvent(db: Db, event: AnalyticsEvent, now = Date.now()): Promise<void> {
  if (!(await isAnalyticsOn(db))) return;
  await db.runAsync('INSERT INTO analytics_queue (event, created_at) VALUES (?, ?)', [JSON.stringify(event), now]);
  // Capped: offline for a long time, or turned on but never sent.
  await db.runAsync(
    'DELETE FROM analytics_queue WHERE created_at < ? OR id <= (SELECT max(id) FROM analytics_queue) - ?',
    [now - ANALYTICS_MAX_AGE_MS + 60 * 60 * 1000, MAX_QUEUED]
  );
}

export async function queuedCount(db: Db): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM analytics_queue', []))!.n;
}

/** The oldest events, up to one batch. */
export async function nextBatch(db: Db): Promise<{ ids: number[]; events: AnalyticsEvent[] }> {
  const rows = await db.getAllAsync<{ id: number; event: string }>(
    'SELECT id, event FROM analytics_queue ORDER BY id LIMIT ?',
    [ANALYTICS_MAX_BATCH]
  );
  return { ids: rows.map((r) => r.id), events: rows.map((r) => JSON.parse(r.event) as AnalyticsEvent) };
}

export async function removeEvents(db: Db, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await db.runAsync(`DELETE FROM analytics_queue WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
}

export type DayStats = {
  props: { sinceInstall: string; sinceLast: string };
  numbers: { streak: number; days7: number; days30: number; newWeek: 0 | 1; newMonth: 0 | 1 };
};

/** Monday-based week number of a local day number (day 0, 1970-01-01, was a Thursday). */
const weekOf = (day: number) => Math.floor((day + 3) / 7);

/**
 * The first open of a local day: records it and returns the return stats for `day_start`
 * (docs/analytics.md A3b). Null if today was already counted, or while statistics are off.
 * Only dates are kept, the last 30 days, on the phone.
 */
export async function startDay(db: Db, now = Date.now()): Promise<DayStats | null> {
  if (!(await isAnalyticsOn(db))) return null;
  const today = localDateKey(now);
  const days: string[] = JSON.parse((await getKv(db, KV_KEYS.analyticsDays)) ?? '[]');
  if (days.includes(today)) return null;
  let firstDay = await getKv(db, KV_KEYS.analyticsFirstDay);
  if (!firstDay) {
    firstDay = today;
    await setKv(db, KV_KEYS.analyticsFirstDay, today);
  }

  const dayNumber = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return localDayNumber(new Date(y, m - 1, d).getTime());
  };
  const todayNumber = localDayNumber(now);
  const previous = days.map(dayNumber);
  // Before older days are forgotten, so a return after a long gap still says how long.
  const last = previous.length > 0 ? Math.max(...previous) : null;
  const used = new Set(previous.filter((n) => todayNumber - n < DAYS_KEPT));
  used.add(todayNumber);

  let streak = 0;
  while (used.has(todayNumber - streak) && streak < DAYS_KEPT) streak++;
  const within = (n: number) => [...used].filter((d) => todayNumber - d < n).length;

  // localDayNumber is the local calendar date as a UTC day, so its ISO date is that date.
  const keyOf = (n: number) => new Date(n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const kept = [...used].sort((a, b) => a - b).map(keyOf);
  await setKv(db, KV_KEYS.analyticsDays, JSON.stringify(kept));

  return {
    props: {
      sinceInstall: dayBucket(todayNumber - dayNumber(firstDay)),
      sinceLast: last === null ? 'first' : dayBucket(todayNumber - last),
    },
    numbers: {
      streak,
      days7: within(7),
      days30: within(30),
      newWeek: last === null || weekOf(last) !== weekOf(todayNumber) ? 1 : 0,
      newMonth: last === null || keyOf(last).slice(0, 7) !== today.slice(0, 7) ? 1 : 0,
    },
  };
}
