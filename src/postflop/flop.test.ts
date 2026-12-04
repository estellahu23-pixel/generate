import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { nextPQuestion } from './drills';
import { equityVsBets } from './flop';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe('new question types', () => {
  it('each type builds valid questions quickly', () => {
    const rng = seeded(9);
    for (const t of ['equity', 'cbet', 'vscbet', 'exploit', 'turncard', 'barrel', 'vsbarrel'] as const) {
      const t0 = Date.now();
      for (let i = 0; i < 15; i++) {
        const q = nextPQuestion([t], rng);
        expect(q.type).toBe(t);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(q.options.length);
        expect(new Set(q.options).size).toBe(q.options.length);
        if (q.accept) expect(q.accept).toContain(q.answer);
        expect(q.explain.length).toBeGreaterThan(10);
        expect(q.explain).not.toContain('undefined');
      }
      expect((Date.now() - t0) / 15, t).toBeLessThan(400);
    }
  }, 60000);

  it('equity question answer matches its formula', () => {
    const rng = seeded(4);
    for (let i = 0; i < 30; i++) {
      const q = nextPQuestion(['equity'], rng);
      expect(q.formula!.startsWith(`${q.prompt.match(/全下，(\S+) 对/)![1]} ${q.options[q.answer]}`)).toBe(true);
    }
  });

  it('a set is far ahead of a c-betting range, air is far behind', () => {
    const rng = seeded(2);
    const board = parseCards('Kh 7d 2c');
    const range = 'AA, KK, QQ, AKs, AKo, AQs, KQs, JTs, 98s';
    expect(equityVsBets(parseCards('7s 7c'), board, range, 'small', rng)).toBeGreaterThan(0.8);
    expect(equityVsBets(parseCards('4s 3s'), board, range, 'small', rng)).toBeLessThan(0.25);
  });
});
