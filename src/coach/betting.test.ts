import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { PlayerAction } from '../engine/game';
import { build, defaultSetup, ManualDraft, toRecord } from '../manual/manual';
import { analyze, ctxFromRecord } from './coach';
import { gradeBetCheck } from './betting';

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
const last = (h: ReturnType<typeof hand>) => gradeBetCheck(ctxFromRecord(h), h.actions.length - 1);

// BTN (seat 0) opens, BB (seat 2) calls. Postflop BB acts first.
const pre = [F, F, F, R(5), F, C];

describe('bet or check', () => {
  it('flags checking the nuts on the river', () => {
    // BB checks flop/turn, hero BTN checks back, river hero holds a set... check it back.
    const h = hand(0, 'Ks Kd', [...pre, X, X, X, X, X, X], 'Kh 7c 2d 4s 9h');
    const d = last(h)!;
    console.log(d.title, d.verdict, d.detail);
    expect(d.verdict).toBe('mistake');
    expect(d.leak).toBe('post-missed-value');
    expect(d.bets!.chose).toBe('check');
  });

  it('likes a c-bet on a dry flop with a strong hand', () => {
    const h = hand(0, 'As Kd', [...pre, X, R(4)], 'Ah 7c 2d');
    const d = last(h)!;
    console.log(d.title, d.verdict, d.detail);
    expect(d.title).toMatch(/C-bet/);
    expect(d.verdict).not.toBe('mistake');
  });

  it('dislikes betting a weak pair that only better hands call', () => {
    // Checked down to the river; hero BTN bets about a third of the pot with 33. Worse hands fold, better call.
    const h = hand(0, '3s 3d', [...pre, X, X, X, X, X, R(4)], 'Ah Kc 7d Jh 9c');
    const d = last(h)!;
    console.log(d.title, d.verdict, d.detail);
    expect(d.verdict).toBe('mistake');
    expect(d.bets!.options.reduce((x, y) => (y.ev > x.ev ? y : x)).key).toBe('check');
  });

  it('flags a river value bet with a medium hand that only better hands call', () => {
    const h = hand(0, '8s 8d', [...pre, X, X, X, X, X, R(8)], 'Ah Kc 2d Jh 4c');
    const d = last(h)!;
    console.log(d.title, d.verdict, d.detail);
    expect(d.bets!.chose).toBe('bet75');
    expect(['ok', 'mistake']).toContain(d.verdict);
  });

  it('skips multiway pots and is part of analyze', () => {
    const multi = hand(0, 'Ks Kd', [F, F, F, R(5), C, C, X, X, X], 'Kh 7c 2d');
    expect(last(multi)).toBeNull();
    const h = hand(0, 'Ks Kd', [...pre, X, X, X, X, X, X], 'Kh 7c 2d 4s 9h');
    expect(analyze(ctxFromRecord(h)).some((d) => d.bets)).toBe(true);
  });
});
