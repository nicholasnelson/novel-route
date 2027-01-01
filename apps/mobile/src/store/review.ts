import { Db } from '../db/db';
import { getKv, KV_KEYS, setKv } from './kv';

/**
 * Google Play's in-app review (docs/ux.md "Rating, sharing and more hints"): asked for once, after
 * the visit that brings the visit log to this many. Google decides whether the sheet actually shows
 * (it has its own quota), and the app never learns what, or whether, someone rated.
 */
export const REVIEW_AFTER_VISITS = 3;

export async function countVisits(db: Db): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM visits', []);
  return row?.n ?? 0;
}

export async function hasRequestedReview(db: Db): Promise<boolean> {
  return (await getKv(db, KV_KEYS.reviewRequested)) !== null;
}

export async function markReviewRequested(db: Db, now = Date.now()): Promise<void> {
  await setKv(db, KV_KEYS.reviewRequested, String(now));
}

/** True when there are enough visits and the review hasn't been asked for yet. */
export async function isReviewDue(db: Db): Promise<boolean> {
  if (await hasRequestedReview(db)) return false;
  return (await countVisits(db)) >= REVIEW_AFTER_VISITS;
}
