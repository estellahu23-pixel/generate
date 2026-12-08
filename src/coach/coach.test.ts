import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { PlayerAction } from '../engine/game';
import { build, defaultSetup, ManualDraft, toRecord } from '../manual/manual';
import { analyze, analyzePostflop, buildReport, ctxFromRecord, gradePostflop, villainRange } from './coach';

const c = (s: string) => parseCards(s);
const R = (to: number): PlayerAction => ({ type: 'raise', to: to * 100 });
const F: PlayerAction = { type: 'fold' }, C: PlayerAction = { type: 'call' }, X: PlayerAction = { type: 'check' };

// 6-max, seat 0 = BTN, 1 = SB, 2 = BB, 3 = UTG, 4 = HJ, 5 = CO. Blinds 1/2, 100bb.
function hand(hero: number, cards: string, actions: PlayerAction[], board = '') {
  const d: ManualDraft = { setup: defaultSetup(6, hero), actions, winner: 'split' };
  d.setup.seats[hero].cards = c(cards);
  const b = c(board);
  b.forEach((x, i) => (d.setup.board[i] = x));
  const built = build(d);
  // Hands in tests stop right after the decision being checked, so they may be unfinished.
  const fake = built.result ?? { net: built.game.players.map(() => 0), pots: [], shown: {}, showdown: false };
  return toRecord(d, { ...built, result: fake });
}

describe('coach: preflop', () => {
  it('praises a standard open and flags an open with trash', () => {
    const good = analyze(ctxFromRecord(hand(3, 'As Ah', [R(5), F, F, F, F, F])));
    expect(good).toHaveLength(1);
    expect(good[0].verdict).toBe('good');
    expect(good[0].spotId).toBe('rfi-UTG');

    const bad = analyze(ctxFromRecord(hand(3, '7c 2d', [R(5), F, F, F, F, F])));
    expect(bad[0].verdict).toBe('mistake');
    expect(bad[0].leak).toBe('rfi-loose');
  });

  it('flags folding a clear open and limping', () => {
    const fold = analyze(ctxFromRecord(hand(0, 'Ks Qs', [F, F, F, F, F])));
    expect(fold[0].leak).toBe('rfi-tight');
    const limp = analyze(ctxFromRecord(hand(3, 'Ks Qs', [C, F, F, F, F, X])));
    expect(limp[0].verdict).toBe('mistake');
    expect(limp[0].leak).toBe('limp');
  });

  it('grades the BB defence against a button open', () => {
    // UTG, HJ, CO fold; BTN opens to 5; SB folds; hero BB.
    const folded = analyze(ctxFromRecord(hand(2, 'Ks 9s', [F, F, F, R(5), F, F])));
    expect(folded[0].spotId).toBe('vs-BB-BTN');
    expect(folded[0].leak).toBe('vsopen-tight');
    const called = analyze(ctxFromRecord(hand(2, '7c 2d', [F, F, F, R(5), F, C], '2s 3h 9d Qc Kh')), false);
    expect(called[0].leak).toBe('vsopen-loose-call');
  });

  it('grades the response to a 3bet', () => {
    // hero UTG opens, BTN 3bets, hero folds AA (absurd) -> overfold
    const r = analyze(ctxFromRecord(hand(3, 'As Ad', [R(5), F, F, R(15), F, F, F])));
    expect(r.map((d) => d.spotId)).toEqual(['rfi-UTG', '3b-UTG']);
    expect(r[1].leak).toBe('vs3bet-overfold');
  });

  it('skips spots with no chart (BB check, non 6-max)', () => {
    expect(analyze(ctxFromRecord(hand(2, '7c 2d', [F, F, F, C, C, X], '2s 3h 9d Qc Kh')), false)).toHaveLength(0);
  });
});

describe('coach: postflop', () => {
  it('estimates villain ranges from the charts', () => {
    const rec = hand(2, 'Ks 9s', [F, F, F, R(5), F, C, X, R(3), F], '2s 3h 9d');
    const ctx = ctxFromRecord(rec);
    expect(villainRange(ctx, 0)).toContain('AA'); // BTN open range
    expect(villainRange(ctx, 0)).toContain('K9s');
  });

  it('a call with top set is fine, a call with air for a big bet is a mistake', () => {
    // BTN opens, BB calls; flop: BB checks, BTN bets 10 into 11, BB calls / folds.
    const set = hand(2, '9s 9h', [F, F, F, R(5), F, C, X, R(10), C], '9d 3h 2s Qc Kh');
    const call = analyzePostflop(set).find((d) => d.need !== undefined)!;
    expect(call.verdict).toBe('good');
    expect(call.need).toBeCloseTo(10 / 31, 2);

    // River: hero has 7-high on a dry board, faces a pot-size bet, calls.
    const air = hand(2, '7s 4s', [F, F, F, R(5), F, C, X, X, X, X, X, R(11), C], 'Ad Kh 9c 2d Jh');
    const d = analyzePostflop(air).find((x) => x.need !== undefined)!;
    expect(d.street).toBe('river');
    expect(d.verdict).toBe('mistake');
    expect(d.leak).toBe('post-bad-call');
  });

  it('folding the nuts to a small bet is flagged', () => {
    const r = hand(2, 'As Ks', [F, F, F, R(5), F, C, X, R(2), F], 'Qs Js Ts');
    const d = gradePostflop(ctxFromRecord(r), r.actions.length - 1)!;
    expect(d.verdict).toBe('mistake');
    expect(d.leak).toBe('post-tight-fold');
  });
});

describe('coach: report', () => {
  it('aggregates leaks and rates by position', () => {
    const hands = [
      hand(0, 'Ks Qs', [F, F, F, F, F]),
      hand(0, 'Kd Qd', [F, F, F, F, F]),
      hand(3, 'As Ah', [R(5), F, F, F, F, F]),
    ];
    const rep = buildReport(hands, new Map());
    expect(rep.graded).toBe(3);
    expect(rep.mistakes).toBe(2);
    expect(rep.leaks[0].tag).toBe('rfi-tight');
    expect(rep.leaks[0].count).toBe(2);
    expect(rep.leaks[0].spotId).toBe('rfi-BTN');
    const btn = rep.rates[0].rows.find((r) => r.key === 'BTN')!;
    expect(btn.n).toBe(2);
    expect(btn.actual).toBe(0);
    expect(btn.expected).toBeGreaterThan(1.9);
  });
});
