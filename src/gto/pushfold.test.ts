import { describe, expect, it } from 'vitest';
import { callEV, eqHand, pushEV } from './pushfold';
import { ALL_HANDS, freqOf, SPOT_BY_ID, SPOTS, spotTotals } from './ranges';

describe('push / fold', () => {
  it('equity table matches known matchups', () => {
    expect(eqHand('AA', 'KK')).toBeCloseTo(0.82, 1);
    expect(eqHand('KK', 'AA')).toBeCloseTo(0.18, 1);
    expect(eqHand('AKo', '22')).toBeCloseTo(0.47, 1);
  });

  it('heads-up 10BB without ante matches the classic Nash numbers', () => {
    expect(spotTotals(SPOT_BY_ID.get('push-SB-10')!).raise).toBeGreaterThan(0.54);
    expect(spotTotals(SPOT_BY_ID.get('push-SB-10')!).raise).toBeLessThan(0.62);
    expect(spotTotals(SPOT_BY_ID.get('cp-BB-SB-10')!).raise).toBeGreaterThan(0.33);
    expect(spotTotals(SPOT_BY_ID.get('cp-BB-SB-10')!).raise).toBeLessThan(0.41);
  });

  it('ranges widen with fewer players behind, shorter stacks and an ante', () => {
    const w = (id: string) => spotTotals(SPOT_BY_ID.get(id)!).raise;
    expect(w('push-UTG-10')).toBeLessThan(w('push-CO-10'));
    expect(w('push-CO-10')).toBeLessThan(w('push-SB-10'));
    expect(w('push-BTN-20')).toBeLessThan(w('push-BTN-8'));
    expect(w('push-BTN-10')).toBeLessThan(w('push-BTN-10a'));
    for (const s of SPOTS.filter((x) => x.kind === 'push')) expect(freqOf(s, 'AA').raise, s.id).toBe(1);
  });

  it('the EV helpers agree with the charts for nearly every hand', () => {
    let n = 0, agree = 0;
    for (const s of SPOTS) {
      if (s.kind !== 'push' && s.kind !== 'callpush') continue;
      for (const h of ALL_HANDS) {
        const play = freqOf(s, h).raise >= 0.5;
        const e = s.kind === 'push' ? pushEV(s, h) : callEV(s, h);
        const good = s.kind === 'push' ? (e as ReturnType<typeof pushEV>).push > e.fold : (e as ReturnType<typeof callEV>).call > e.fold;
        n++; if (good === play) agree++;
      }
    }
    expect(agree / n).toBeGreaterThan(0.95);
  });
});
