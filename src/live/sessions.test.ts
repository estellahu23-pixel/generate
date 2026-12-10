import { describe, expect, it } from 'vitest';
import { bbFromStakes, hoursFor, Session, stats } from './sessions';

let i = 0;
const s = (hours: number, buyIn: number, cashOut: number, extra: Partial<Session> = {}): Session => ({
  id: `s${i}`, time: 1_700_000_000_000 + i++ * 86_400_000, hours, stakes: '1/2', bb: 2, venue: 'A', buyIn, cashOut, tags: [], note: '', ...extra,
});

describe('live sessions', () => {
  it('reads the big blind from the stakes', () => {
    expect(bbFromStakes('1/2')).toBe(2);
    expect(bbFromStakes('2/5/10')).toBe(5);
    expect(bbFromStakes('25-50')).toBe(50);
    expect(bbFromStakes('abc')).toBeNull();
  });

  it('adds up profit, rates and drawdown', () => {
    const list = [s(4, 400, 600), s(5, 400, 0), s(3, 400, 700), s(2, 200, 100, { stakes: '2/5', bb: 5, venue: 'B', hands: 70 })];
    const r = stats(list);
    expect(r.n).toBe(4);
    expect(r.hours).toBe(14);
    expect(r.profit).toBe(200 - 400 + 300 - 100);
    expect(r.perHour).toBeCloseTo(0, 5);
    // bb: +100, -200, +150, -20 = 30 bb over 14 h
    expect(r.bbPerHour).toBeCloseTo(30 / 14, 5);
    // hands: 120 + 150 + 90 + 70
    expect(r.bb100).toBeCloseTo((30 / 430) * 100, 5);
    expect(r.bb100Exact).toBe(false);
    expect(r.winning).toBe(2);
    // running total 200, -200, 100, 0: peak 200, low -200
    expect(r.drawdown).toBe(400);
    expect(r.curve.map((c) => c.total)).toEqual([200, -200, 100, 0]);
    expect(r.best!.cashOut).toBe(700);
    expect(r.worst!.cashOut).toBe(0);
    expect(r.byStakes.map((g) => g.key)).toEqual(['1/2', '2/5']);
    expect(r.range![0]).toBeLessThan(r.bbPerHour);
    expect(r.range![1]).toBeGreaterThan(r.bbPerHour);
  });

  it('compares tagged sessions with the rest', () => {
    const r = stats([s(4, 400, 800), s(4, 400, 0, { tags: ['tilt'] }), s(4, 400, 600)]);
    const t = r.byTag.find((x) => x.tag === 'tilt')!;
    expect(t.withRate).toBeCloseTo(-200 / 4, 5);
    expect(t.withoutRate).toBeCloseTo(300 / 8, 5);
  });

  it('gives no range with fewer than three sessions', () => {
    expect(stats([s(3, 100, 200)]).range).toBeNull();
    expect(stats([]).n).toBe(0);
    expect(hoursFor(80, 5)).toBe(984);
  });
});
