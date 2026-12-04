import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { HandCategory } from '../engine/evaluator';
import { countOuts, exactEquity, nextPQuestion, nutsOf, PTYPES } from './drills';

const c = parseCards;
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe('postflop drills', () => {
  it('counts a flush draw vs an overpair as 9 outs', () => {
    // hero 7h6h on Ah 9h 2c, villain KK: hearts win (9), no straight cards help (needs 8 and 5... only gutshot? 7-6 + 9 needs 8 & 5).
    const { outs } = countOuts(c('7h 6h'), c('Ks Kd'), c('Ah 9h 2c'));
    expect(outs).toHaveLength(9);
    expect(outs.every((o) => o.makes === 'Flush')).toBe(true);
  });

  it('open-ended straight draw: 8 outs, minus cards that also help the villain', () => {
    expect(countOuts(c('9s 8d'), c('As Ac'), c('7h 6c 2s')).outs).toHaveLength(8);
  });

  it('finds the nuts', () => {
    expect(nutsOf(c('Ks Qs Js')).category).toBe(HandCategory.StraightFlush);
    expect(nutsOf(c('Kd Kc 7h 2s 3d')).category).toBe(HandCategory.Quads);
    expect(nutsOf(c('Kd 9c 4h 2s')).category).toBe(HandCategory.Trips);
  });

  it('exact equity from outs', () => {
    expect(exactEquity(9, 1)).toBeCloseTo(9 / 46);
    expect(exactEquity(9, 2)).toBeCloseTo(0.35, 2);
    expect(exactEquity(8, 2)).toBeCloseTo(0.315, 2);
  });

  it('every question type generates a valid question', () => {
    const rng = seeded(7);
    for (const t of PTYPES) {
      for (let i = 0; i < 30; i++) {
        const q = nextPQuestion([t.type], rng);
        expect(q.type).toBe(t.type);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(q.options.length);
        expect(new Set(q.options).size).toBe(q.options.length);
        expect(q.options.length).toBeGreaterThanOrEqual(2);
        if (q.type === 'outs') expect(q.options[q.answer]).toBe(String(q.outs!.length));
      }
    }
  }, 60000);

  it('pot odds answers match the formula', () => {
    const rng = seeded(3);
    for (let i = 0; i < 40; i++) {
      const q = nextPQuestion(['potodds'], rng);
      const need = Math.round((q.bet! / (q.pot! + 2 * q.bet!)) * 100);
      expect(q.options[q.answer]).toBe(`${need}%`);
    }
  });
});

describe('showdown explanation', () => {
  it('names the deciding card, and the winner agrees with the answer', () => {
    const rng = seeded(11);
    let checked = 0;
    for (let i = 0; i < 200; i++) {
      const q = nextPQuestion(['showdown'], rng);
      const m = q.explain.match(/你是 (\S+)，对手是 (\S+)，(你|对手)赢/);
      if (!m) continue;
      checked++;
      expect(m[1]).not.toBe(m[2]);
      expect(q.options[q.answer]).toBe(m[3] === '你' ? '你赢' : '对手赢');
    }
    expect(checked).toBeGreaterThan(20);
  });
});
