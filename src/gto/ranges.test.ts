import { describe, expect, it } from 'vitest';
import { ALL_HANDS, freqOf, gridLabel, parseRange, SPOT_BY_ID, SPOTS, spotFor, spotTotals } from './ranges';
import type { LoggedAction } from '../engine/game';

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
      if (s.id !== 'iso-BB' && s.id !== 'bvb-BB') expect(freqOf(s, '72o').raise + freqOf(s, '72o').call, `${s.id} 72o`).toBe(0);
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

describe('live charts', () => {
  const total = (id: string) => spotTotals(SPOTS.find((s) => s.id === id)!);
  it('full-ring opens widen with position and early seats are tighter than 6-max UTG', () => {
    const order = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN'].map((p) => total(`rfi9-${p}`).raise);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
    expect(order[0]).toBeLessThan(total('rfi-UTG').raise);
    expect(order[0]).toBeGreaterThan(0.06);
  });
  it('iso-raises widen with position, and the BB never folds to a limp', () => {
    const order = ['LJ', 'HJ', 'CO', 'BTN'].map((p) => total(`iso-${p}`).raise);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
    expect(total('iso-BB').fold).toBeLessThan(1e-9);
    expect(freqOf(SPOTS.find((s) => s.id === 'iso-BB')!, 'AA').raise).toBe(1);
  });
});

describe('chart lookup', () => {
  const post = (seat: number, amount: number) => ({ seat, type: 'post' as const, amount, street: 'preflop' as const, total: amount });
  const act = (seat: number, type: 'call' | 'fold' | 'raise', amount = 0) => ({ seat, type, amount, street: 'preflop' as const, total: amount });
  it('uses the iso chart after a limp at 6-max', () => {
    // 6 seats, button 0: SB 1, BB 2, UTG 3, HJ 4, CO 5. UTG limps, HJ folds, hero on CO.
    const actions = [post(1, 50), post(2, 100), act(3, 'call', 100), act(4, 'fold')];
    const r = spotFor({ n: 6, button: 0, heroSeat: 5, bb: 100, stackStart: 10000, actions });
    expect(r.spot?.id).toBe('iso-CO');
  });
  it('uses the full-ring open chart at a 9-handed table', () => {
    // 9 seats, button 0: UTG is seat 3, UTG+1 seat 4.
    const actions = [post(1, 50), post(2, 100), act(3, 'fold')];
    const r = spotFor({ n: 9, button: 0, heroSeat: 4, bb: 100, stackStart: 10000, actions });
    expect(r.spot?.id).toBe('rfi9-UTG+1');
  });

  it('blind vs blind: SB limps the middle, BB never folds to a limp', () => {
    const sb = SPOT_BY_ID.get('bvb-SB')!, bb = SPOT_BY_ID.get('bvb-BB')!;
    const t = spotTotals(sb);
    expect(t.call).toBeGreaterThan(t.raise);
    expect(t.fold).toBeGreaterThan(0.15);
    expect(freqOf(sb, 'AA').raise).toBe(1);
    expect(freqOf(sb, 'Q9o').call).toBe(1);
    expect(freqOf(sb, '72o').fold).toBe(1);
    for (const h of ALL_HANDS) expect(freqOf(bb, h).fold).toBeCloseTo(0, 9);
  });

  it('spotFor: BB facing only an SB limp uses the blind-vs-blind chart', () => {
    // 6 seats, button 0: SB = 1, BB = 2, UTG = 3, HJ = 4, CO = 5.
    const fold = (seat: number) => ({ street: 'preflop', seat, type: 'fold' }) as LoggedAction;
    const actions = [fold(3), fold(4), fold(5), fold(0), { street: 'preflop', seat: 1, type: 'call', to: 1 } as LoggedAction];
    const look = spotFor({ n: 6, button: 0, heroSeat: 2, bb: 1, stackStart: 100, actions });
    expect(look.spot?.id).toBe('bvb-BB');
  });
});
