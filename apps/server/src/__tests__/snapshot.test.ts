import { SnapshotResponse } from '@novel-route/shared';
import { app, snapshotRun } from '../index';
import { reportError } from '../monitoring';
import {
  buildSnapshot,
  readStoredSnapshot,
  refreshSnapshot,
  SNAPSHOT_CHECK_MS,
  SNAPSHOT_KV_KEY,
  SNAPSHOT_MAX_AGE_MS,
  SNAPSHOT_STALE_MS,
} from '../snapshot';
import { markRemoved, snapshotParts, snapshotVersion, upsertLibraries } from '../store';
import { createTestD1, createTestKV } from './helpers';

vi.mock('../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../monitoring')>()),
  reportError: vi.fn(async () => {}),
}));

const libs = (n: number, title = 'Library') =>
  Array.from({ length: n }, (_, i) => ({ id: `sl:${i}`, title: `${title} ${i}`, latitude: -34.9 + i / 1000, longitude: 138.6 }));

/** Runs waitUntil tasks so the test can await them. */
function testCtx() {
  const tasks: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => tasks.push(p), passThroughOnException: () => {}, props: {} };
  return { ctx: ctx as unknown as ExecutionContext, settle: () => Promise.all(tasks) };
}

const T0 = Date.UTC(2026, 11, 14);

describe('snapshotVersion', () => {
  it('matches the version snapshotParts builds', async () => {
    const DB = createTestD1();
    expect(await snapshotVersion(DB)).toBe((await snapshotParts(DB)).version);
    await upsertLibraries(DB, libs(5), 1000);
    await markRemoved(DB, ['sl:2'], 2000);
    expect(await snapshotVersion(DB)).toBe((await snapshotParts(DB)).version);
  });
});

describe('refreshSnapshot (cron)', () => {
  it('stores the snapshot, then rebuilds only when due and changed or old', async () => {
    const DB = createTestD1();
    const kv = createTestKV();
    await upsertLibraries(DB, libs(3), 1000);

    expect(await refreshSnapshot(DB, kv, T0)).toBe('rebuilt');
    const stored = await readStoredSnapshot(kv, T0);
    expect(stored).toEqual(await buildSnapshot(DB, T0));
    expect(JSON.parse(stored!.body).generatedAt).toBe(new Date(T0).toISOString());

    // Within the check interval nothing is read, even if libraries changed.
    await upsertLibraries(DB, libs(4), 2000);
    expect(await refreshSnapshot(DB, kv, T0 + SNAPSHOT_CHECK_MS - 1)).toBe('skipped');
    expect(kv.puts).toBe(1);

    // Due and changed: rebuilt with the new library.
    const t1 = T0 + SNAPSHOT_CHECK_MS;
    expect(await refreshSnapshot(DB, kv, t1)).toBe('rebuilt');
    expect((JSON.parse((await readStoredSnapshot(kv, t1))!.body) as SnapshotResponse).libraries).toHaveLength(4);

    // Due but unchanged: no write.
    const t2 = t1 + SNAPSHOT_CHECK_MS;
    expect(await refreshSnapshot(DB, kv, t2)).toBe('unchanged');
    expect(kv.puts).toBe(2);
    // The check time moved, so the next run is skipped again.
    expect(await refreshSnapshot(DB, kv, t2 + 1)).toBe('skipped');

    // Unchanged but old: rebuilt so generatedAt stays recent.
    const t3 = t1 + SNAPSHOT_MAX_AGE_MS;
    expect(await refreshSnapshot(DB, kv, t3)).toBe('rebuilt');
    expect((await readStoredSnapshot(kv, t3))!.generatedAt).toBe(t3);
  });

  it('reports a failed rebuild and keeps going', async () => {
    vi.mocked(reportError).mockClear();
    const DB = createTestD1();
    const kv = createTestKV();
    kv.put = async () => {
      throw new Error('KV put failed');
    };
    expect(await snapshotRun(DB, kv, T0)).toBe('failed');
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'KV put failed' }), { where: 'snapshot' });
  });
});

describe('GET /v1/snapshot with the stored copy', () => {
  it('serves the KV copy without reading the libraries table', async () => {
    const DB = createTestD1();
    const kv = createTestKV();
    await upsertLibraries(DB, libs(3), 1000);
    await refreshSnapshot(DB, kv, Date.now());
    const stored = (await readStoredSnapshot(kv, Date.now()))!;

    // Changes after the build don't show until the cron rebuilds.
    await upsertLibraries(DB, libs(5), 2000);
    const { ctx } = testCtx();
    const res = await app.request('/v1/snapshot', {}, { DB, SNAPSHOT: kv }, ctx);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(stored.body);
    const etag = res.headers.get('ETag')!;
    expect(etag).toBe(`W/"${stored.version}"`);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');

    const again = await app.request('/v1/snapshot', { headers: { 'If-None-Match': etag } }, { DB, SNAPSHOT: kv }, ctx);
    expect(again.status).toBe(304);
  });

  it('builds from D1 when KV is empty, and stores the result', async () => {
    const DB = createTestD1();
    const kv = createTestKV();
    await upsertLibraries(DB, libs(2), 1000);
    const { ctx, settle } = testCtx();
    const res = await app.request('/v1/snapshot', {}, { DB, SNAPSHOT: kv }, ctx);
    const body = (await res.json()) as SnapshotResponse;
    expect(body.libraries).toHaveLength(2);
    await settle();
    const stored = await readStoredSnapshot(kv, Date.now());
    expect(stored?.version).toBe(body.version);
    expect(JSON.parse(stored!.body)).toEqual(body);
    // The cron then counts it as freshly built.
    expect(await refreshSnapshot(DB, kv, Date.now())).toBe('skipped');
  });

  it('ignores a stored copy the cron stopped updating', async () => {
    const DB = createTestD1();
    const kv = createTestKV();
    await upsertLibraries(DB, libs(1), 1000);
    await refreshSnapshot(DB, kv, Date.now() - SNAPSHOT_STALE_MS - 1);
    await upsertLibraries(DB, libs(3), 2000);
    const { ctx } = testCtx();
    const body = (await (await app.request('/v1/snapshot', {}, { DB, SNAPSHOT: kv }, ctx)).json()) as SnapshotResponse;
    expect(body.libraries).toHaveLength(3);
  });

  it('treats a value without metadata as missing', async () => {
    const kv = createTestKV();
    kv.store.set(SNAPSHOT_KV_KEY, { value: '{}', metadata: null });
    expect(await readStoredSnapshot(kv, T0)).toBeNull();
  });
});
