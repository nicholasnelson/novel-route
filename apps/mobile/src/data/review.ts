import * as StoreReview from 'expo-store-review';
import { isTestLab } from '../../modules/test-lab';
import { Db } from '../db/db';
import { isReviewDue, markReviewRequested } from '../store/review';
import { track } from './analytics';

/**
 * Asks Google Play for its in-app review sheet, once ever, if the visit log has reached
 * `REVIEW_AFTER_VISITS` (store/review.ts). Not in development builds or on Play's pre-launch test
 * devices. Marked as asked before the request, so a failure never leads to asking twice.
 * Never throws.
 */
export async function requestReviewIfDue(db: Db): Promise<boolean> {
  try {
    if (__DEV__ || isTestLab()) return false;
    if (!(await isReviewDue(db))) return false;
    if (!(await StoreReview.isAvailableAsync()) || !(await StoreReview.hasAction())) return false;
    await markReviewRequested(db);
    track('review_requested');
    await StoreReview.requestReview();
    return true;
  } catch {
    return false;
  }
}
