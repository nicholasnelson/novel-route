import { createTestDb } from '../../test/testDb';
import { deleteVisit, logVisit } from '../visitLog';
import { countVisits, hasRequestedReview, isReviewDue, markReviewRequested, REVIEW_AFTER_VISITS } from '../review';

const T0 = Date.UTC(2026, 11, 23, 2, 0);
const HOUR = 60 * 60 * 1000;

describe('review', () => {
  it('is due from the third visit, counting past visits and repeat visits', async () => {
    const db = await createTestDb();
    expect(REVIEW_AFTER_VISITS).toBe(3);
    await logVisit(db, 'sl:1', 'manual', T0);
    await logVisit(db, 'sl:1', 'manual', T0 + 2 * HOUR);
    expect(await countVisits(db)).toBe(2);
    expect(await isReviewDue(db)).toBe(false);

    await logVisit(db, 'sl:2', 'manual', T0 - 48 * HOUR);
    expect(await isReviewDue(db)).toBe(true);
  });

  it('is no longer due once the third visit is undone', async () => {
    const db = await createTestDb();
    await logVisit(db, 'sl:1', 'manual', T0);
    await logVisit(db, 'sl:2', 'manual', T0);
    const third = await logVisit(db, 'sl:3', 'manual', T0);
    expect(await isReviewDue(db)).toBe(true);
    await deleteVisit(db, third!.id);
    expect(await isReviewDue(db)).toBe(false);
  });

  it('is asked for only once', async () => {
    const db = await createTestDb();
    for (const id of ['sl:1', 'sl:2', 'sl:3', 'sl:4']) await logVisit(db, id, 'manual', T0);
    expect(await hasRequestedReview(db)).toBe(false);
    await markReviewRequested(db, T0);
    expect(await hasRequestedReview(db)).toBe(true);
    expect(await isReviewDue(db)).toBe(false);
  });
});
