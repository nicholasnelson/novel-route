import * as StoreReview from 'expo-store-review';
import { createTestDb } from '../../test/testDb';
import { logVisit } from '../../store/visitLog';
import { hasRequestedReview } from '../../store/review';
import { requestReviewIfDue } from '../review';
import { track } from '../analytics';

jest.mock('expo-store-review', () => ({
  isAvailableAsync: jest.fn(async () => true),
  hasAction: jest.fn(async () => true),
  requestReview: jest.fn(async () => {}),
}));
jest.mock('../../../modules/test-lab', () => ({ isTestLab: jest.fn(() => false) }));
jest.mock('../analytics', () => ({ track: jest.fn() }));

const T0 = Date.UTC(2026, 11, 23, 2, 0);

async function dbWithVisits(n: number) {
  const db = await createTestDb();
  for (let i = 0; i < n; i++) await logVisit(db, `sl:${i}`, 'manual', T0);
  return db;
}

describe('requestReviewIfDue', () => {
  const g = global as unknown as { __DEV__: boolean };
  const dev = g.__DEV__;
  beforeEach(() => {
    g.__DEV__ = false;
    jest.clearAllMocks();
  });
  afterAll(() => { g.__DEV__ = dev; });

  it('does nothing before the third visit', async () => {
    const db = await dbWithVisits(2);
    expect(await requestReviewIfDue(db)).toBe(false);
    expect(StoreReview.requestReview).not.toHaveBeenCalled();
    expect(await hasRequestedReview(db)).toBe(false);
  });

  it('asks once from the third visit, and never again', async () => {
    const db = await dbWithVisits(3);
    expect(await requestReviewIfDue(db)).toBe(true);
    expect(StoreReview.requestReview).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('review_requested');

    await logVisit(db, 'sl:9', 'manual', T0);
    expect(await requestReviewIfDue(db)).toBe(false);
    expect(StoreReview.requestReview).toHaveBeenCalledTimes(1);
  });

  it('does not ask when Play has no review flow, and can ask later', async () => {
    (StoreReview.hasAction as jest.Mock).mockResolvedValueOnce(false);
    const db = await dbWithVisits(3);
    expect(await requestReviewIfDue(db)).toBe(false);
    expect(await hasRequestedReview(db)).toBe(false);
  });

  it('counts a failed request as asked, so it never repeats', async () => {
    (StoreReview.requestReview as jest.Mock).mockRejectedValueOnce(new Error('no Play'));
    const db = await dbWithVisits(3);
    expect(await requestReviewIfDue(db)).toBe(false);
    expect(await hasRequestedReview(db)).toBe(true);
  });

  it('never asks in development builds', async () => {
    g.__DEV__ = true;
    const db = await dbWithVisits(3);
    expect(await requestReviewIfDue(db)).toBe(false);
    expect(StoreReview.requestReview).not.toHaveBeenCalled();
  });
});
