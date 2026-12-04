import { describe, expect, it } from 'vitest';
import { parseCards } from './cards';
import { CalcError, combosForLabel, EquityCalc, rangeCombos } from './calc';

const cards = (s: string) => ({ kind: 'cards' as const, cards: parseCards(s) });
const range = (text: string) => ({ kind: 'range' as const, text });

describe('equity calculator', () => {
  it('expands labels into the right number of combos', () => {
    expect(combosForLabel('AKs')).toHaveLength(4);
    expect(combosForLabel('AKo')).toHaveLength(12);
    expect(combosForLabel('77')).toHaveLength(6);
    expect(rangeCombos('')).toHaveLength(1326);
  });

  it('enumerates a flop exactly', () => {
    const r = new EquityCalc([cards('As Ah'), cards('Kd Kc')], parseCards('2s 7h 9d')).runAll();
    expect(r.exact).toBe(true);
    expect(r.space).toBe(990);
    expect(r.equity[0] + r.equity[1]).toBeCloseTo(1, 9);
    expect(r.equity[1]).toBeGreaterThan(0.07);
    expect(r.equity[1]).toBeLessThan(0.1);
  });

  it('a finished board gives a single exact result', () => {
    const r = new EquityCalc([cards('As Ks'), cards('Qd Qc')], parseCards('Qs Js Ts 2d 3c')).runAll();
    expect(r.space).toBe(1);
    expect(r.equity).toEqual([1, 0]);
  });

  it('counts split pots', () => {
    const r = new EquityCalc([cards('Ad Kd'), cards('Ac Kc')], parseCards('2s 3h 9s Ts')).runAll();
    expect(r.tie[0]).toBeGreaterThan(0.9);
    expect(r.equity[0]).toBeCloseTo(0.5, 2);
  });

  it('AA vs KK preflop by simulation is about 82/18', () => {
    const r = new EquityCalc([cards('As Ah'), cards('Kd Kc')], [], 40_000).runAll();
    expect(r.exact).toBe(false);
    expect(r.equity[0]).toBeGreaterThan(0.79);
    expect(r.equity[0]).toBeLessThan(0.85);
  });

  it('handles ranges and random hands', () => {
    const r = new EquityCalc([cards('As Ah'), range('KK')], [], 20_000).runAll();
    expect(r.equity[0]).toBeGreaterThan(0.79);
    const v = new EquityCalc([cards('7c 2d'), cards('')], [], 20_000).runAll();
    expect(v.equity[0]).toBeGreaterThan(0.29);
    expect(v.equity[0]).toBeLessThan(0.38);
    const cats = v.heroCategories.reduce((a, b) => a + b, 0);
    expect(cats).toBeCloseTo(1, 6);
  });

  it('rejects impossible input', () => {
    expect(() => new EquityCalc([cards('As Ah'), cards('As Kd')], [])).toThrow(CalcError);
    expect(() => new EquityCalc([cards('As Ah'), range('AA')], parseCards('Ad 2c 3c'))).toThrow(CalcError);
    expect(() => new EquityCalc([cards('As Ah'), range('QQ+, Kx')], [])).toThrow(CalcError);
    expect(() => new EquityCalc([cards('As Ah')], [])).toThrow(CalcError);
  });
});
