import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { applyAction, startHand } from '../engine/game';
import { readRangeQuestion } from './readq';
import { classAt, lineFromActions, readLine } from './readrange';

const c = parseCards;
function rng(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
}

describe('reading a line', () => {
  it('missed draws are air on the river', () => {
    expect(classAt(c('Ah 5h'), c('Kh 9h 2c 7s 3d'))).toBe('air');
    expect(classAt(c('Kd Jd'), c('Kh 9h 2c 7s 3d'))).toBe('top');
  });
  it('a big bet removes most medium hands and air', () => {
    const board = c('Ks 8d 3c');
    const pre = readLine('22+, A2s+, K9s+, QTs+, JTs, ATo+, KJo+', board, []).steps[0].dist;
    const after = readLine('22+, A2s+, K9s+, QTs+, JTs, ATo+, KJo+', board, [{ street: 'flop', act: 'bet', frac: 0.75 }]).steps[1].dist;
    expect(after.mid).toBeLessThan(pre.mid);
    expect(after.strong + after.top).toBeGreaterThan(pre.strong + pre.top);
  });
  it('reads the bet sizes of a line from the hand log', () => {
    const g = startHand(Array.from({ length: 6 }, (_, i) => ({ name: `p${i}`, stack: 10000 })), 0, 50, 100, 1);
    applyAction(g, { type: 'fold' }); applyAction(g, { type: 'fold' }); applyAction(g, { type: 'fold' }); // UTG HJ CO
    applyAction(g, { type: 'raise', to: 250 }); // BTN
    applyAction(g, { type: 'fold' }); // SB
    applyAction(g, { type: 'call' }); // BB
    applyAction(g, { type: 'check' }); // BB flop
    applyAction(g, { type: 'raise', to: 400 }); // BTN bets ~3/4 pot (550)
    applyAction(g, { type: 'call' }); // BB
    const btn = lineFromActions(g.actions, 0), bb = lineFromActions(g.actions, 2);
    expect(btn).toHaveLength(1);
    expect(btn[0].act).toBe('bet');
    expect(btn[0].frac).toBeCloseTo(400 / 550, 2);
    expect(bb.map((a) => a.act)).toEqual(['check', 'call']);
    expect(bb[1].frac).toBeCloseTo(400 / 550, 2);
  });
});

describe('读范围 questions', () => {
  it('are well formed', { timeout: 60000 }, () => {
    const r = rng(5);
    for (let i = 0; i < 60; i++) {
      const q = readRangeQuestion(r);
      expect(q.options.length).toBeGreaterThanOrEqual(3);
      expect(new Set(q.options).size).toBe(q.options.length);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.steps!.length).toBeGreaterThanOrEqual(2);
      if (i < 4) console.log(q.prompt, '\n  ', q.options, '→', q.options[q.answer], '\n  ', q.formula ?? '', q.explain);
    }
  });
});
