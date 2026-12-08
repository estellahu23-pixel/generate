import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { PlayerAction } from '../engine/game';
import { build, defaultSetup, ManualDraft, toRecord } from '../manual/manual';
import { analyze, ctxFromRecord, Decision } from './coach';
import { collectSpots, isFixed, spotFrom } from './myhands';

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

describe('my hands as questions', () => {
  it('turns a loose UTG open into a fold question', () => {
    const h = hand(3, '7c 2d', [R(5), F, F, F, F, F]);
    const ds = analyze(ctxFromRecord(h));
    const s = spotFrom(h, ds[0])!;
    expect(s.actual).toBe('raise');
    expect(s.correct).toEqual(['fold']);
    expect(s.options.map((o) => o.label)).toContain('Limp');
    expect(s.pot).toBe(300); // blinds only
    expect(s.toCall).toBe(200);
  });

  it('asks a BB defence with the open in context', () => {
    const h = hand(2, 'Ks 9s', [F, F, F, R(5), F, F]);
    const s = spotFrom(h, analyze(ctxFromRecord(h))[0])!;
    expect(s.actual).toBe('fold');
    expect(s.correct).not.toContain('fold');
    expect(s.toCall).toBe(300);
    expect(s.context.join(' ')).toMatch(/BTN/);
  });

  it('builds a postflop call/fold spot from equity and need', () => {
    const h = hand(2, '7c 2d', [F, F, F, R(5), F, C, X, R(4), C], '2s 3h 9d');
    const i = h.actions.length - 1;
    const d: Decision = { index: i, street: 'flop', verdict: 'mistake', title: '', detail: 'x', equity: 0.2, need: 0.3 };
    const s = spotFrom(h, d)!;
    expect(s.board).toHaveLength(3);
    expect(s.correct).toEqual(['fold']);
    expect(s.accept).toEqual([]);
    expect(spotFrom(h, { ...d, equity: 0.28 })!.accept).toEqual(['call']);
  });

  it('collects only mistakes, newest hand first', () => {
    const a = hand(3, '7c 2d', [R(5), F, F, F, F, F]);
    const b = { ...hand(0, 'Ks Qs', [F, F, F, F, F]), id: 'b' };
    const good = { ...hand(3, 'As Ah', [R(5), F, F, F, F, F]), id: 'g' };
    const spots = collectSpots([a, good, b], (h) => analyze(ctxFromRecord(h)));
    expect(spots.map((s) => s.hand.id)).toEqual(['b', a.id]);
  });

  it('counts a spot fixed after two right answers ending right', () => {
    expect(isFixed({ right: 2, wrong: 1, lastOk: true })).toBe(true);
    expect(isFixed({ right: 3, wrong: 1, lastOk: false })).toBe(false);
    expect(isFixed(undefined)).toBe(false);
  });
});

describe('my hands: bet or check', () => {
  it('asks a river check-back with the nuts again as check / bet', () => {
    const h = hand(0, 'Ks Kd', [F, F, F, R(5), F, C, X, X, X, X, X, X], 'Kh 7c 2d 4s 9h');
    const ds = analyze(ctxFromRecord(h));
    const d = ds.find((x) => x.bets)!;
    const s = spotFrom(h, d)!;
    expect(s.actual).toBe('check');
    expect(s.options.map((o) => o.key)).toEqual(['check', 'bet33', 'bet75']);
    expect(s.correct).not.toContain('check');
    expect(s.toCall).toBe(0);
    expect(s.explain.length).toBeGreaterThan(2);
  });
});
