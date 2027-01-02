import { Db } from '../db/db';

export const KV_KEYS = {
  nonce: 'street_library_nonce',
  /** Version (ETag) of the last server snapshot stored; set once the whole map is on the device. */
  snapshotVersion: 'snapshot_version',
  /** When the server was last asked for a newer snapshot (epoch ms). */
  snapshotCheckedAt: 'snapshot_checked_at',
  /** After a server error, don't ask for the snapshot again before this time (epoch ms). */
  snapshotRetryAt: 'snapshot_retry_at',
  /** "1" when the map shows only libraries due for a visit. */
  dueOnly: 'map_due_only',
  /** Where the map was looking when the app last went to the background (JSON, `store/mapCamera.ts`). */
  mapCamera: 'map_camera',
  /** "0" when shared visits are turned off (store/reports.ts). */
  sharing: 'share_reports',
  /** When last-seen dates were last downloaded (epoch ms). */
  sightingsCheckedAt: 'sightings_checked_at',
  /** "0" when usage statistics are turned off (store/analytics.ts). */
  analytics: 'analytics_on',
  /** Local dates (YYYY-MM-DD, JSON array, last 30 days) the app was opened, for the daily return stats. */
  analyticsDays: 'analytics_days',
  /** Local date the app was first opened with usage statistics in it (stands in for the install date). */
  analyticsFirstDay: 'analytics_first_day',
  /** When Google Play's in-app review was asked for (epoch ms; store/review.ts). Asked once, ever. */
  reviewRequested: 'review_requested',
  /** When this install of the app was made (epoch ms), to notice a restored backup (store/restore.ts). */
  installedAt: 'installed_at',
} as const;

export async function getKv(db: Db, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setKv(db: Db, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}
