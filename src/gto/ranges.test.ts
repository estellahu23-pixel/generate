import { describe, expect, it } from 'vitest';
import { ALL_HANDS, freqOf, gridLabel, parseRange, SPOTS, spotTotals } from './ranges';

describe('range parser', () => {
  it('expands plus, dash and connector ranges', () => {
    expect([...parseRange('QQ+').keys()]).toEqual(['QQ', 'KK', 'AA']);
    expect([...parseRange('K9s+').keys()]).toEqual(['K9s', 'KTs', 'KJs', 'KQs']);
    expect([...parseRange('88-66').keys()]).toEqual(['88', '77', '66']);
    expect([...parseRange('A9o-A7o').keys()]).toEqual(['A9o', 'A8o', 'A7o']);
    expect([...parseRange('T9s-87s').keys()]).toEqual(['T9s', '98s', '87s']);
    expect(parseRange('AKs:0.5, AKs:0.25').get('AKs')).toBe(0.25);
  });
  it('rejects malformed tokens', () => {
    expect(() => parseRange('KAs')).toThrow();
    expect(() => parseRange('AK')).toThrow();
    expect(() => parseRange('AKs:2')).toThrow();
  });
  it('grid covers all 169 hands once', () => {
    expect(new Set(ALL_HANDS).size).toBe(169);
    expect(gridLabel(0, 0)).toBe('AA');
    expect(gridLabel(0, 1)).toBe('AKs');
    expect(gridLabel(1, 0)).toBe('AKo');
  });
});

describe('chart data', () => {
  it('every hand sums to at most 100% and labels are valid', () => {
    const valid = new Set(ALL_HANDS);
    for (const s of SPOTS) {
      for (const h of [...s.raise.keys(), ...s.call.keys()]) expect(valid.has(h), `${s.id} ${h}`).toBe(true);
      for (const h of ALL_HANDS) {
        const f = freqOf(s, h);
        expect(f.raise + f.call, `${s.id} ${h}`).toBeLessThanOrEqual(1 + 1e-9);
      }
      expect(freqOf(s, 'AA').fold, `${s.id} AA`).toBe(0);
      expect(freqOf(s, '72o').raise + freqOf(s, '72o').call, `${s.id} 72o`).toBe(0);
    }
  });
  it('open ranges widen with position', () => {
    const pct = (id: string) => spotTotals(SPOTS.find((s) => s.id === id)!).raise;
    const order = ['rfi-UTG', 'rfi-HJ', 'rfi-CO', 'rfi-BTN'].map(pct);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
    expect(order[0]).toBeGreaterThan(0.12);
    expect(order[0]).toBeLessThan(0.2);
    expect(order[3]).toBeGreaterThan(0.38);
    expect(order[3]).toBeLessThan(0.52);
  });
  it('BB defends wider against later openers', () => {
    const def = (id: string) => 1 - spotTotals(SPOTS.find((s) => s.id === id)!).fold;
    expect(def('vs-BB-BTN')).toBeGreaterThan(def('vs-BB-CO'));
    expect(def('vs-BB-CO')).toBeGreaterThan(def('vs-BB-UTG'));
  });
});
