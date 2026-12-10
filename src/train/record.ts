import type { Decision } from '../coach/coach';
import { postflopFor, storePostflop } from '../coach/cache';
import { allDecisions, Choice, collectSpots, isFixed, isRight, loadProgress, MySpot, saveProgress, spotFrom } from '../coach/myhands';
import type { Question, Verdict } from '../gto/drill';
import { SPOT_BY_ID } from '../gto/ranges';
import type { PQuestion } from '../postflop/drills';
import { loadHands, type HandRecord } from '../storage';
import { logAnswer } from './log';
import { dayKey } from './log';
import { addMistake, itemId, loadReviews, ReviewItem, review } from './srs';

/*
 * One place that turns an answer into progress: the answer log (daily goal, path)
 * and the review deck (a miss is scheduled; a review result moves the item between boxes).
 * Returns true when the answer added a new review card.
 */

export function recordRange(q: Question, v: Verdict, reviewId?: string): boolean {
  const ok = v !== 'wrong';
  const spot = SPOT_BY_ID.get(q.spotId);
  if (spot) logAnswer(spot.depth ? `range:depth${spot.depth}` : `range:${spot.kind}`, ok);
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

// ---------------- Your own hands ----------------

/**
 * Put mistakes from your own hands into the review deck, once each: a spot already carded, or already
 * fixed in 错题重练, is left alone. Returns how many cards were added.
 */
export function cardSpots(spots: MySpot[], now = Date.now()): number {
  const prog = loadProgress();
  const deck = new Set(loadReviews().map((r) => r.id));
  let n = 0;
  for (const s of spots) {
    const p = prog[s.id];
    const card = { kind: 'mine' as const, handId: s.hand.id, index: s.d.index, from: 'table' as const };
    if (p?.carded || isFixed(p) || deck.has(itemId(card))) continue;
    addMistake(card, now);
    prog[s.id] = { right: p?.right ?? 0, wrong: p?.wrong ?? 0, lastOk: p?.lastOk ?? false, carded: true };
    n++;
  }
  if (n) saveProgress(prog);
  return n;
}

/** The coach's mistakes in a hand just saved become review cards. Postflop decisions are graded now unless given. */
export function learnFromHand(h: HandRecord, post?: Decision[]): number {
  let ds: Decision[] = [];
  if (h.board.length) {
    if (post) { ds = post; storePostflop(h.id, post); } else ds = postflopFor(h);
  }
  return cardSpots(collectSpots([h], (x) => allDecisions(x, ds)));
}

/** The question behind a 'mine' card, or null when its hand is gone or no longer gives a clean question. */
export function resolveMine(item: Extract<ReviewItem, { kind: 'mine' }>, hands: HandRecord[] = loadHands()): MySpot | null {
  const h = hands.find((x) => x.id === item.handId);
  if (!h) return null;
  const pre = h.actions[item.index]?.street === 'preflop';
  const d = allDecisions(h, pre || !h.board.length ? [] : postflopFor(h)).find((x) => x.index === item.index);
  return d ? spotFrom(h, d) : null;
}

/**
 * An answer to one of your own spots, from 错题重练 or a training session. Updates the 错题重练 progress,
 * the answer log and the review card: a session review moves it between boxes; in 错题重练 a card counts
 * as reviewed only when due (so a burst of answers cannot skip boxes), but a miss always sends it back.
 */
export function recordMine(s: MySpot, c: Choice, reviewId?: string, now = Date.now()): { ok: boolean; added: boolean } {
  const ok = isRight(s, c);
  logAnswer('mine', ok);
  const prog = loadProgress();
  const p = prog[s.id] ?? { right: 0, wrong: 0, lastOk: false };
  const id = reviewId ?? itemId({ kind: 'mine', handId: s.hand.id, index: s.d.index, from: 'table' });
  const card = loadReviews().find((r) => r.id === id);
  let added = false;
  if (card) {
    if (reviewId || !ok || card.due <= dayKey(now)) review(id, ok, now);
  } else if (!ok) {
    addMistake({ kind: 'mine', handId: s.hand.id, index: s.d.index, from: 'table' }, now);
    added = true;
  }
  prog[s.id] = { ...p, right: p.right + (ok ? 1 : 0), wrong: p.wrong + (ok ? 0 : 1), lastOk: ok, carded: p.carded || added || !!card };
  saveProgress(prog);
  return { ok, added };
}

