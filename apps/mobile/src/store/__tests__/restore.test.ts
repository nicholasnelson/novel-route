import { Db } from '../../db/db';
import { createTestDb } from '../../test/testDb';
import { isAnalyticsOn, queuedCount, queueEvent, setAnalyticsOn } from '../analytics';
import { getSeenHints, markHintSeen } from '../hints';
import { getSighting, isSharing, nextDueReport, queueReport, setSharing } from '../reports';
import { settleAfterRestore } from '../restore';
import { hasRequestedReview, markReviewRequested } from '../review';
import { getRecentVisits, logVisit } from '../visitLog';

const OLD_INSTALL = Date.UTC(2026, 11, 1);
const NEW_INSTALL = Date.UTC(2027, 0, 2, 3);
const DAY_MS = 24 * 60 * 60 * 1000;

describe('settleAfterRestore', () => {
  let db: Db;
  const now = NEW_INSTALL - 60 * 60 * 1000;
  const due = () => nextDueReport(db, now + DAY_MS);

  beforeEach(async () => {
    db = await createTestDb();
  });

  async function useTheApp() {
    const visit = await logVisit(db, 'sl:1', 'manual', now);
    await queueReport(db, 'seen', visit!.id, 'sl:1', now, now);
    await queueReport(db, 'missing', 'm1', 'sl:2', now, now);
    await queueEvent(db, { name: 'app_open', at: now, session: 'abcdefghijklmnop', props: { start: 'cold' } }, now);
  }

  it('drops nothing the first time a version with this check runs, or on later opens', async () => {
    await useTheApp();
    expect(await settleAfterRestore(db, OLD_INSTALL)).toBe(false);
    expect(await settleAfterRestore(db, OLD_INSTALL)).toBe(false);
    expect(await due()).not.toBeNull();
    expect(await queuedCount(db)).toBe(1);
  });

  it('never sends what was waiting in the backup, and keeps the visits', async () => {
    await settleAfterRestore(db, OLD_INSTALL);
    await useTheApp();
    expect(await settleAfterRestore(db, NEW_INSTALL)).toBe(true);
    expect(await due()).toBeNull();
    expect(await queuedCount(db)).toBe(0);
    expect((await getRecentVisits(db, 10)).map((v) => v.libraryId)).toEqual(['sl:1']);
    expect((await getSighting(db, 'sl:2')).myMissing).toHaveLength(1);
  });

  it('sends new reports as usual after a restore', async () => {
    await settleAfterRestore(db, OLD_INSTALL);
    await useTheApp();
    await settleAfterRestore(db, NEW_INSTALL);
    await queueReport(db, 'seen', 'v2', 'sl:3', now, now);
    expect(await settleAfterRestore(db, NEW_INSTALL)).toBe(false);
    expect((await due())?.libraryId).toBe('sl:3');
  });

  it('keeps opt-outs, seen hints and the review request', async () => {
    await settleAfterRestore(db, OLD_INSTALL);
    await setSharing(db, false);
    await setAnalyticsOn(db, false);
    await markHintSeen(db, 'sharing');
    await markReviewRequested(db);
    await settleAfterRestore(db, NEW_INSTALL);
    expect(await isSharing(db)).toBe(false);
    expect(await isAnalyticsOn(db)).toBe(false);
    expect((await getSeenHints(db)).has('sharing')).toBe(true);
    expect(await hasRequestedReview(db)).toBe(true);
  });
});
