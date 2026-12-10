import type { PQuestion } from '../postflop/drills';
import { addDays, dayKey } from './log';

/*
 * Spaced repetition (Leitner boxes). A wrong answer puts the item in box 0, due tomorrow.
 * Each correct review moves it up a box and pushes the next review further out;
 * after the last box it is considered learned and removed. A wrong review sends it back to box 0.
 */

export const INTERVALS = [1, 3, 7, 14, 30]; // days until the next review, by box

interface Base { id: string; box: number; due: string; added: number; from: 'drill' | 'table' }
export type ReviewItem =
  | (Base & { kind: 'range'; spotId: string; hand: string })
  | (Base & { kind: 'post'; q: PQuestion })
  /** A mistake from your own hand history, asked again at that moment (see coach/myhands.ts). */
  | (Base & { kind: 'mine'; handId: string; index: number });

export type NewItem =
  | { kind: 'range'; spotId: string; hand: string; from: 'drill' | 'table' }
  | { kind: 'post'; q: PQuestion; from: 'drill' | 'table' }
  | { kind: 'mine'; handId: string; index: number; from: 'drill' | 'table' };

const KEY = 'poker.srs.v1';
const MAX = 400;

export function loadReviews(): ReviewItem[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}
function save(l: ReviewItem[]) {
  try { localStorage.setItem(KEY, JSON.stringify(l.slice(-MAX))); } catch { /* ignore */ }
}

export const itemId = (n: NewItem) =>
  n.kind === 'range' ? `r:${n.spotId}:${n.hand}` : n.kind === 'mine' ? `m:${n.handId}:${n.index}` : `p:${n.q.type}:${n.q.prompt}:${(n.q.hero ?? []).join()}:${(n.q.board ?? []).join()}:${n.q.pot ?? ''}:${n.q.bet ?? ''}`;

/** Record a miss. An item already in the deck goes back to box 0. */
export function addMistake(n: NewItem, now = Date.now()): ReviewItem[] {
  const id = itemId(n);
  const l = loadReviews().filter((x) => x.id !== id);
  const due = addDays(dayKey(now), 1);
  const base = { id, box: 0, due, added: now, from: n.from };
  l.push(
    n.kind === 'range' ? { ...base, kind: 'range', spotId: n.spotId, hand: n.hand }
      : n.kind === 'mine' ? { ...base, kind: 'mine', handId: n.handId, index: n.index }
        : { ...base, kind: 'post', q: n.q },
  );
  save(l);
  return l;
}

/** Apply a review result. Returns the updated item, or null once it is learned. */
export function review(id: string, ok: boolean, now = Date.now()): ReviewItem | null {
  const l = loadReviews();
  const i = l.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const it = { ...l[i] };
  const today = dayKey(now);
  if (ok) {
    it.box++;
    if (it.box >= INTERVALS.length) { l.splice(i, 1); save(l); return null; }
    it.due = addDays(today, INTERVALS[it.box]);
  } else {
    it.box = 0;
    it.due = addDays(today, 1);
  }
  l[i] = it;
  save(l);
  return it;
}

/** Correct answer outside a review (e.g. in a normal drill) on an item in the deck counts as a review only when it is due. */
export function dueItems(l: ReviewItem[], today = dayKey()): ReviewItem[] {
  return l.filter((x) => x.due <= today).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.box - b.box));
}

/** Take a card out of the deck (its hand was deleted). */
export function dropReview(id: string) { save(loadReviews().filter((x) => x.id !== id)); }

export const clearReviews = () => localStorage.removeItem(KEY);
