import { analyze, ctxFromRecord } from '../coach/coach';
import type { Question, Verdict } from '../gto/drill';
import { SPOT_BY_ID } from '../gto/ranges';
import type { PQuestion } from '../postflop/drills';
import type { HandRecord } from '../storage';
import { logAnswer } from './log';
import { addMistake, review } from './srs';

/*
 * One place that turns an answer into progress: the answer log (daily goal, path)
 * and the review deck (a miss is scheduled; a review result moves the item between boxes).
 * Returns true when the answer added a new review card.
 */

export function recordRange(q: Question, v: Verdict, reviewId?: string): boolean {
  const ok = v !== 'wrong';
  const spot = SPOT_BY_ID.get(q.spotId);
  if (spot) logAnswer(`range:${spot.kind}`, ok);
  if (reviewId) { review(reviewId, ok); return false; }
  if (!ok) { addMistake({ kind: 'range', spotId: q.spotId, hand: q.hand, from: 'drill' }); return true; }
  return false;
}

export function recordPost(q: PQuestion, ok: boolean, reviewId?: string): boolean {
  logAnswer(`post:${q.type}`, ok);
  if (reviewId) { review(reviewId, ok); return false; }
  if (!ok) { addMistake({ kind: 'post', q, from: 'drill' }); return true; }
  return false;
}

/** Preflop mistakes the coach finds in a played hand become review cards. Returns how many. */
export function learnFromHand(h: HandRecord): number {
  let n = 0;
  for (const d of analyze(ctxFromRecord(h), false)) {
    if (d.verdict === 'mistake' && d.spotId && d.hand) {
      addMistake({ kind: 'range', spotId: d.spotId, hand: d.hand, from: 'table' });
      n++;
    }
  }
  return n;
}
