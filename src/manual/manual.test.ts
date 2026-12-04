import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { PlayerAction } from '../engine/game';
import { heroStats } from '../storage';
import { build, defaultSetup, ManualDraft, POSITION_NAMES, resize, seatOrder, toRecord } from './manual';

const c = (s: string) => parseCards(s);
function draft(actions: PlayerAction[], patch: (d: ManualDraft) => void = () => {}): ManualDraft {
  const d: ManualDraft = { setup: defaultSetup(6, 3), actions, winner: null };
  d.setup.seats[3].cards = c('As Kd'); // hero UTG
  patch(d);
  return d;
}
const R = (to: number): PlayerAction => ({ type: 'raise', to: to * 100 });
const F: PlayerAction = { type: 'fold' }, C: PlayerAction = { type: 'call' }, X: PlayerAction = { type: 'check' };

describe('manual entry', () => {
  it('positions and acting order', () => {
    expect(POSITION_NAMES[6][3]).toBe('UTG');
    expect(seatOrder(6)).toEqual([3, 4, 5, 0, 1, 2]);
    expect(seatOrder(2)).toEqual([0, 1]);
    for (let n = 2; n <= 9; n++) expect(POSITION_NAMES[n]).toHaveLength(n);
  });

  it('starts with UTG to act and the real hero cards dealt', () => {
    const b = build(draft([]));
    expect(b.game.toAct).toBe(3);
    expect(b.game.players[3].hole).toEqual(c('As Kd'));
    expect(b.game.players[2].totalBet).toBe(200);
  });

  it('a hand won preflop needs no board', () => {
    const d = draft([R(6), F, F, F, F, F]);
    const b = build(d);
    expect(b.need).toBeNull();
    expect(b.result!.net[3]).toBe(300); // won the blinds (1 + 2)
    const rec = toRecord(d, b);
    expect(rec.board).toEqual([]);
    expect(rec.source).toBe('manual');
    expect(rec.players[3].position).toBe('UTG');
    expect(rec.players[0].hole).toEqual([]);
    expect(heroStats([rec]).pfr).toBe(1);
  });

  it('pauses for the flop, then uses the entered cards', () => {
    const pre = [R(6), F, F, C, F, F];
    let b = build(draft([...pre, X]));
    expect(b.need).toMatchObject({ kind: 'board', street: 'flop' });
    expect(b.applied).toBe(6);
    expect(b.game.board).toEqual([]);
    b = build(draft([...pre, X, R(8), C], (d) => { d.setup.board = [...c('Ah 7c 2d'), null, null]; }));
    expect(b.game.board).toEqual(c('Ah 7c 2d'));
    expect(b.need).toMatchObject({ kind: 'board', street: 'turn' });
  });

  it('showdown with known cards is settled by the evaluator', () => {
    const d = draft([R(6), F, F, C, F, F, X, X, X, X, X, X], (d2) => {
      d2.setup.board = c('Ah 7c 2d 9s 3h');
      d2.setup.seats[0].cards = c('Qs Qd');
    });
    const b = build(d);
    expect(b.need).toBeNull();
    expect(b.result!.net[3]).toBe(900); // pot 6+6+1+2 = 15 units, hero put in 6
    expect(b.result!.shown[3].name).toBe('One Pair');
  });

  it('asks for a winner when villain cards are unknown', () => {
    const acts = [R(6), F, F, C, F, F, X, X, X, X, X, X];
    const set = (d: ManualDraft) => { d.setup.board = c('Ah 7c 2d 9s 3h'); };
    let b = build(draft(acts, set));
    expect(b.need).toEqual({ kind: 'winner', live: [0, 3] });
    b = build({ ...draft(acts, set), winner: 0 });
    expect(b.result!.net[0]).toBe(900);
    expect(b.result!.net[3]).toBe(-600);
    b = build({ ...draft(acts, set), winner: 'split' });
    expect(b.result!.net[3] + b.result!.net[0]).toBe(300);
  });

  it('drops actions that no longer fit after a setup change', () => {
    const d = draft([R(6), F, F, F, F, F]);
    d.setup = resize(d.setup, 3);
    const b = build(d);
    expect(b.applied).toBeLessThan(6);
  });

  it('all-in preflop needs the whole board', () => {
    const b = build(draft([R(200), F, F, C, F, F], (d) => { d.setup.board = [...c('Ah 7c 2d'), null, null]; }));
    expect(b.need).toMatchObject({ kind: 'board', street: 'turn' });
  });
});
