import { getMeta, setMeta, snapshotParts, snapshotVersion } from './store';

/**
 * The prebuilt snapshot (docs/server.md "Snapshot"). The cron writes the finished JSON to KV,
 * so an edge-cache miss in any data centre reads one KV value instead of building ~1.6 MB of
 * JSON from every row in D1 while the client waits. Play's US pre-launch devices got HTTP 504s
 * on those cold builds.
 */

/** The KV key holding the snapshot body; its metadata is a StoredSnapshotMeta. */
export const SNAPSHOT_KV_KEY = 'snapshot';
/** The cron looks at the libraries table this often (each check reads every row's version columns). */
export const SNAPSHOT_CHECK_MS = 60 * 60 * 1000;
/**
 * A stored copy is rebuilt after this long even if nothing changed, so its `generatedAt` (the
 * app's freshness time for every row) stays as recent as the old 6-hour edge cache kept it.
 */
export const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** A stored copy older than this is ignored (the cron has stopped) and the request builds from D1. */
export const SNAPSHOT_STALE_MS = 12 * 60 * 60 * 1000;

/** D1 meta row: what the cron last stored and when it last looked. */
const STATE_KEY = 'snapshot_state';
type SnapshotState = { version: string; builtAt: number; checkedAt: number };
type StoredSnapshotMeta = { version: string; generatedAt: number };

export type Snapshot = { body: string; version: string; generatedAt: number };

/** Build the snapshot JSON from D1. SQLite builds each part; the Worker only joins strings. */
export async function buildSnapshot(db: D1Database, now: number): Promise<Snapshot> {
  const { parts, version } = await snapshotParts(db);
  // Each part is a JSON array; splice their contents into one.
  const rows = parts.map((p) => p.slice(1, -1)).filter((p) => p.length > 0).join(',');
  const body = `{"version":${JSON.stringify(version)},"generatedAt":"${new Date(now).toISOString()}","libraries":[${rows}]}`;
  return { body, version, generatedAt: now };
}

/** Write a snapshot to KV and remember it in D1 so the cron knows when to rebuild. */
export async function storeSnapshot(kv: KVNamespace, db: D1Database, snapshot: Snapshot): Promise<void> {
  const metadata: StoredSnapshotMeta = { version: snapshot.version, generatedAt: snapshot.generatedAt };
  await kv.put(SNAPSHOT_KV_KEY, snapshot.body, { metadata });
  const state: SnapshotState = { version: snapshot.version, builtAt: snapshot.generatedAt, checkedAt: snapshot.generatedAt };
  await setMeta(db, STATE_KEY, JSON.stringify(state));
}

/** The stored snapshot, or null if there is none or it is too old to trust. */
export async function readStoredSnapshot(kv: KVNamespace, now: number): Promise<Snapshot | null> {
  const { value, metadata } = await kv.getWithMetadata<StoredSnapshotMeta>(SNAPSHOT_KV_KEY, 'text');
  if (value === null || !metadata || typeof metadata.version !== 'string') return null;
  if (now - metadata.generatedAt > SNAPSHOT_STALE_MS) return null;
  return { body: value, version: metadata.version, generatedAt: metadata.generatedAt };
}

export type RefreshResult = 'skipped' | 'unchanged' | 'rebuilt';

/**
 * Cron step: at most every SNAPSHOT_CHECK_MS, compare the libraries' version with the stored
 * copy and rebuild it when it changed or is SNAPSHOT_MAX_AGE_MS old. The other runs read one
 * meta row and stop.
 */
export async function refreshSnapshot(db: D1Database, kv: KVNamespace, now: number): Promise<RefreshResult> {
  const raw = await getMeta(db, STATE_KEY);
  const state = raw ? (JSON.parse(raw) as SnapshotState) : null;
  if (state && now - state.checkedAt < SNAPSHOT_CHECK_MS) return 'skipped';

  if (state && now - state.builtAt < SNAPSHOT_MAX_AGE_MS && (await snapshotVersion(db)) === state.version) {
    await setMeta(db, STATE_KEY, JSON.stringify({ ...state, checkedAt: now }));
    return 'unchanged';
  }
  await storeSnapshot(kv, db, await buildSnapshot(db, now));
  return 'rebuilt';
}
