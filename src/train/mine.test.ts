import { beforeEach, describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { PlayerAction } from '../engine/game';
import { build, defaultSetup, ManualDraft, toRecord } from '../manual/manual';
import { loadProgress } from '../coach/myhands';
import { ask } from './daily';
import { addDays, dayKey } from './log';
import { learnFromHand, recordMine, resolveMine } from './record';
import { dueItems, loadReviews } from './srs';

const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  },
});
beforeEach(() => mem.clear());

const c = (s: string) => parseCards(s);
const R = (to: number): PlayerAction => ({ type: 'raise', to: to * 100 });
const F: PlayerAction = { type: 'fold' }, C: PlayerAction = { type: 'call' }, X: PlayerAction = { type: 'check' };
function hand(hero: number, cards: string, actions: PlayerAction[], board = '') {
  const d: ManualDraft = { setup: defaultSetup(6, hero), actions, winner: 'split' };
  d.setup.seats[hero].cards = c(cards);
  c(board).forEach((x, i) => (d.setup.board[i] = x));
  const built = build(d);
  const fake = built.result ?? { net: built.game.players.map(() => 0), pots: [], shown: {}, showdown: false };
  return toRecord(d, { ...built, result: fake });
}
const save = (...hs: ReturnType<typeof hand>[]) => mem.set('poker.hands.v1', JSON.stringify(hs));
const tomorrow = () => new Date(Date.now() + 86_400_000).getTime();

describe('your own mistakes in the review deck', () => {
  it('cards each mistake of a saved hand once, preflop and postflop', () => {
    // Loose UTG open (preflop mistake); river check-back with a set (postflop mistake) in another hand.
    const a = hand(3, '7c 2d', [R(5), F, F, F, F, F]);
    const b = { ...hand(0, 'Ks Kd', [F, F, F, R(5), F, C, X, X, X, X, X, X], 'Kh 7c 2d 4s 9h'), id: 'b' };
    save(a, b);
    expect(learnFromHand(a)).toBe(1);
    expect(learnFromHand(b)).toBeGreaterThanOrEqual(1);
    expect(learnFromHand(a)).toBe(0);
    const deck = loadReviews();
    expect(deck.every((r) => r.kind === 'mine')).toBe(true);
    expect(deck[0].due).toBe(addDays(dayKey(), 1));
  });

  it('asks a due card as the real spot and moves it up a box when right', () => {
    const a = hand(3, '7c 2d', [R(5), F, F, F, F, F]);
    save(a);
    learnFromHand(a);
    const [card] = dueItems(loadReviews(), dayKey(tomorrow()));
    const q = ask({ why: 'review', item: card });
    expect(q.kind).toBe('mine');
    if (q.kind !== 'mine') return;
    expect(q.spot.correct).toEqual(['fold']);
    const r = recordMine(q.spot, 'fold', q.reviewId, tomorrow());
    expect(r.ok).toBe(true);
    expect(loadReviews()[0].box).toBe(1);
    expect(loadProgress()[q.spot.id]).toMatchObject({ right: 1, lastOk: true, carded: true });
  });

  it('does not let 错题重练 skip boxes, but a miss always resets', () => {
    const a = hand(3, '7c 2d', [R(5), F, F, F, F, F]);
    save(a);
    learnFromHand(a);
    const spot = resolveMine(loadReviews()[0] as Extract<ReturnType<typeof loadReviews>[number], { kind: 'mine' }>)!;
    recordMine(spot, 'fold'); // not due yet: no box change
    expect(loadReviews()[0].box).toBe(0);
    recordMine(spot, 'fold', undefined, tomorrow());
    expect(loadReviews()[0].box).toBe(1);
    recordMine(spot, 'raise', undefined, tomorrow());
    expect(loadReviews()[0].box).toBe(0);
  });

  it('drops a card whose hand was deleted', () => {
    const a = hand(3, '7c 2d', [R(5), F, F, F, F, F]);
    save(a);
    learnFromHand(a);
    save();
    const [card] = loadReviews();
    expect(ask({ why: 'review', item: card }).kind).toBe('post');
    expect(loadReviews()).toHaveLength(0);
  });
});
