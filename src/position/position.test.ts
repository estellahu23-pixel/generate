import { describe, expect, it } from 'vitest';
import { positionQuestion } from './quiz';
import { hasPosition, nextHand, postflopOrder, preflopOrder, SEATS } from './seats';

describe('seats', () => {
  it('orders action before and after the flop', () => {
    expect(preflopOrder(6)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
    expect(postflopOrder(6)).toEqual(['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN']);
    expect(preflopOrder(9)[0]).toBe('UTG');
    expect(postflopOrder(9).at(-1)).toBe('BTN');
  });
  it('moves a player the opposite way to the button', () => {
    expect(nextHand(6, 'BB')).toBe('SB');
    expect(nextHand(6, 'SB')).toBe('BTN');
    expect(nextHand(6, 'BTN')).toBe('CO');
    expect(nextHand(6, 'UTG')).toBe('BB');
    expect(nextHand(9, 'LJ')).toBe('UTG+2');
    // A full orbit comes back to the start.
    for (const n of [6, 9] as const) {
      let p = 'BB';
      for (let i = 0; i < n; i++) p = nextHand(n, p);
      expect(p).toBe('BB');
    }
  });
  it('knows who has position', () => {
    expect(hasPosition(6, 'BTN', 'BB')).toBe(true);
    expect(hasPosition(6, 'UTG', 'BB')).toBe(true);
    expect(hasPosition(6, 'BB', 'SB')).toBe(true);
    expect(hasPosition(6, 'HJ', 'CO')).toBe(false);
  });
});

describe('position questions', () => {
  it('always have a valid, unique answer', () => {
    let seed = 3;
    const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 2000; i++) {
      const q = positionQuestion(rng);
      expect(q.type).toBe('position');
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(q.options.length);
      expect(new Set(q.options).size).toBe(q.options.length);
      if (q.seats?.you) expect(SEATS[q.seats.n]).toContain(q.seats.you);
      // "Who has position" answers must agree with the seat order.
      const m = q.prompt.match(/人桌，(\S+) Open，(\S+) 跟注，其他人都弃牌。翻牌后谁有位置/);
      if (m) expect(q.options[q.answer]).toBe(hasPosition(q.seats!.n, m[1], m[2]) ? m[1] : m[2]);
    }
  });
});
