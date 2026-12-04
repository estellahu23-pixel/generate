import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import { nextPQuestion } from './drills';
import { RIVER_POT, riverQuestion, sizeEVs, villainRiverRange } from './river';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe('river sizing', () => {
  const hero = parseCards('As Ks');
  const board = parseCards('Qs Js Ts 4d 2c'); // royal flush
  const range = villainRiverRange(hero, board);

  it('builds a weighted river range without the dead cards', () => {
    expect(range.length).toBeGreaterThan(100);
    const dead = new Set([...hero, ...board]);
    expect(range.every((x) => !dead.has(x.cards[0]) && !dead.has(x.cards[1]) && x.w > 0)).toBe(true);
  });

  it('the nuts: checking wins the pot, betting wins more, and more against a station', () => {
    const s = sizeEVs(evaluate([...hero, ...board]).score, range, 'station');
    expect(s[0].ev).toBeCloseTo(RIVER_POT, 5);
    expect(s[1].ev).toBeGreaterThan(s[0].ev);
    expect(s[3].ev).toBeGreaterThan(s[1].ev);
  });

  it('a hand that never wins should not value bet into a station', () => {
    const weak = parseCards('3h 5h');
    const b = parseCards('Ac Kd Qh 9s 8c');
    const r = villainRiverRange(weak, b);
    const s = sizeEVs(evaluate([...weak, ...b]).score, r, 'station');
    expect(s[0].ev).toBeGreaterThanOrEqual(s[3].ev);
  });

  it('generated questions have a clear answer that is among the accepted ones', () => {
    const rng = seeded(5);
    for (let i = 0; i < 30; i++) {
      const q = riverQuestion(rng);
      expect(q.ok).toContain(q.best);
      expect(q.ok.length).toBeLessThanOrEqual(2);
      const p = nextPQuestion(['riversize'], rng);
      expect(p.options).toHaveLength(5);
      expect(p.accept).toContain(p.answer);
      expect(p.explain.length).toBeGreaterThan(20);
    }
  });
});
