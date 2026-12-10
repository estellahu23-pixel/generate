import { describe, expect, it } from 'vitest';
import { PlayerAction } from '../engine/game';
import { build, defaultSetup, ManualDraft, toRecord } from '../manual/manual';
import { parseCards } from '../engine/cards';
import { analyze, ctxFromRecord } from '../coach/coach';
import { depthFor } from './depth';
import { ALL_HANDS, freqOf, SPOT_BY_ID, SPOTS, spotFor, spotTotals } from './ranges';

const f = (id: string, h: string) => freqOf(SPOT_BY_ID.get(id)!, h);

describe('40BB and 200BB charts', () => {
  it('exist for every 6-max Open, facing Open and facing 3Bet chart', () => {
    for (const s of SPOTS.filter((x) => !x.depth && (x.kind === 'rfi' || x.kind === 'vsOpen' || x.kind === 'vs3bet'))) {
      expect(SPOT_BY_ID.has(`${s.id}@40`)).toBe(true);
      expect(SPOT_BY_ID.has(`${s.id}@200`)).toBe(true);
    }
  });

  it('keep every frequency in range and never above 100% per hand', () => {
    for (const s of SPOTS.filter((x) => x.depth)) for (const h of ALL_HANDS) {
      const q = freqOf(s, h);
      expect(q.raise + q.call).toBeLessThanOrEqual(1.0001);
      expect(q.fold).toBeGreaterThanOrEqual(-0.0001);
    }
  });

  it('play the top hands at every depth and junk at none', () => {
    for (const s of SPOTS.filter((x) => x.depth)) {
      expect(freqOf(s, 'AA').fold).toBe(0);
      expect(freqOf(s, '72o').fold).toBe(1);
    }
  });

  it('move speculative hands the expected way', () => {
    expect(f('rfi-UTG@40', '22').raise).toBeLessThan(f('rfi-UTG', '22').raise);
    expect(f('rfi-UTG@200', '22').raise).toBeGreaterThan(f('rfi-UTG', '22').raise);
    expect(f('rfi-UTG@200', 'KJo').raise).toBeLessThan(f('rfi-UTG', 'KJo').raise);
    expect(f('vs-BTN-CO@40', 'JJ').raise).toBe(1);
    expect(f('vs-BTN-CO@200', 'JJ').call).toBeGreaterThan(0);
    expect(SPOT_BY_ID.get('vs-BTN-CO@40')!.raiseLabel).toBe('All-in');
    expect(spotTotals(SPOT_BY_ID.get('vs-BB-BTN@40')!).fold).toBeGreaterThan(spotTotals(SPOT_BY_ID.get('vs-BB-BTN')!).fold);
  });

  it('picks the chart by stack size', () => {
    expect(depthFor(40)).toBe(40);
    expect(depthFor(100)).toBe(100);
    expect(depthFor(250)).toBe(200);
    const ctx = (bb: number) => ({ n: 6, button: 0, heroSeat: 3, bb: 100, stackStart: bb * 100, actions: [] });
    expect(spotFor(ctx(40)).spot?.id).toBe('rfi-UTG@40');
    expect(spotFor(ctx(100)).spot?.id).toBe('rfi-UTG');
    expect(spotFor(ctx(200)).spot?.id).toBe('rfi-UTG@200');
    expect(spotFor(ctx(20)).spot?.id).toBe('push-LJ-20');
  });
});

describe('coach at other depths', () => {
  const R = (to: number): PlayerAction => ({ type: 'raise', to: to * 100 });
  const F: PlayerAction = { type: 'fold' };
  function hand(hero: number, cards: string, actions: PlayerAction[], stackBB: number) {
    const d: ManualDraft = { setup: defaultSetup(6, hero), actions, winner: 'split' };
    d.setup.seats.forEach((s) => (s.stack = stackBB * d.setup.bb));
    d.setup.seats[hero].cards = parseCards(cards);
    const built = build(d);
    const fake = built.result ?? { net: built.game.players.map(() => 0), pots: [], shown: {}, showdown: false };
    return toRecord(d, { ...built, result: fake });
  }

  it('grades a 20BB BTN shove (ATo) with the push chart, and a min-raise there as "should shove"', () => {
    // UTG, HJ, CO fold; hero BTN.
    const shove = analyze(ctxFromRecord(hand(0, 'As Td', [F, F, F, R(40)], 20)));
    expect(shove[0].spotId).toBe('push-BTN-20');
    expect(shove[0].verdict).toBe('good');
    const small = analyze(ctxFromRecord(hand(0, 'As Td', [F, F, F, R(5)], 20)));
    expect(small[0].verdict).toBe('ok');
    expect(small[0].detail).toMatch(/全下/);
  });

  it('uses the 200BB chart for a deep open', () => {
    const d = analyze(ctxFromRecord(hand(3, '2s 2d', [R(5), F, F, F, F, F], 200)));
    expect(d[0].spotId).toBe('rfi-UTG@200');
  });
});
