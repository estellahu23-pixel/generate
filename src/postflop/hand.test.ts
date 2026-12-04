import { describe, expect, it } from 'vitest';
import { parseCards } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import { oppReadQuestion, OPP_TYPES } from '../opponents/types';
import { drawsOf, madeHand } from './hand';
import { drawQuestion, handNameQuestion } from './reading';

const c = parseCards;
function rng(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
}

describe('made hand', () => {
  it('names the kind of pair', () => {
    expect(madeHand(c('Ks Jd'), c('Kh 9c 4d')).text).toMatch(/^顶对（K），踢脚 J/);
    expect(madeHand(c('9s 8d'), c('Kh 9c 4d')).text).toMatch(/^第二对/);
    expect(madeHand(c('4s 3d'), c('Kh 9c 4d')).text).toMatch(/^底对/);
    expect(madeHand(c('As Ad'), c('Kh 9c 4d')).text).toMatch(/^超对/);
    expect(madeHand(c('Qs Qd'), c('Kh 9c 4d')).text).toMatch(/^口袋对子 QQ/);
    expect(madeHand(c('9s 9d'), c('Kh 9c 4d')).text).toMatch(/^Set/);
    expect(madeHand(c('As 9d'), c('Kh 9c 9h')).text).toMatch(/^Trips/);
  });
  it('spots when the board plays', () => {
    expect(madeHand(c('2s 3d'), c('Th Jc Qd Kh As')).board).toBe(true);
  });
});

describe('draws', () => {
  it('flush draw: 9', () => {
    const d = drawsOf(c('Ah 7h'), c('Kh 9h 2c'));
    expect(d.kind).toBe('flush');
    expect(d.outs).toHaveLength(9);
  });
  it('open-ended: 8', () => {
    const d = drawsOf(c('8s 7d'), c('6h 5c Kd'));
    expect(d.kind).toBe('oesd');
    expect(d.openEnded).toBe(true);
    expect(d.outs).toHaveLength(8);
  });
  it('double gutshot counts as 8 but is not open-ended', () => {
    const d = drawsOf(c('9s 7d'), c('6h 5c 3d'));
    expect(d.kind).toBe('oesd');
    expect(d.openEnded).toBe(false);
    expect(d.outs).toHaveLength(8);
  });
  it('gutshot: 4, including the wheel', () => {
    expect(drawsOf(c('9s 8d'), c('6h 5c Kd')).outs).toHaveLength(4);
    const w = drawsOf(c('As 2d'), c('3h 4c Kd'));
    expect(w.kind).toBe('gutshot');
    expect(w.outs).toHaveLength(4);
  });
  it('combo draw: 15', () => {
    const d = drawsOf(c('8h 7h'), c('6h 5c 2h'));
    expect(d.kind).toBe('flush+oesd');
    expect(d.outs).toHaveLength(15);
  });
  it('a straight on the board alone is not your draw', () => {
    // Board 9 8 7 6: any T or 5 makes a straight for everyone; your 2 2 adds nothing.
    expect(drawsOf(c('2s 2d'), c('9h 8c 7d 6s')).straightOuts).toHaveLength(0);
  });
  it('nothing once you have a straight', () => {
    expect(drawsOf(c('9s 8d'), c('7h 6c 5d')).kind).toBe('none');
  });
});

describe('reading questions', () => {
  it('认牌型 answers match the evaluator', () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const q = handNameQuestion(r);
      expect(q.options.length).toBeGreaterThanOrEqual(3);
      expect(new Set(q.options).size).toBe(q.options.length);
      expect(q.shown![0].name).toBe(q.options[q.answer]);
      expect(evaluate([...q.hero!, ...q.board!]).best).toHaveLength(5);
    }
  });
  it('认听牌 out counts match the textbook numbers', () => {
    const r = rng(11);
    for (let i = 0; i < 150; i++) {
      const q = drawQuestion(r);
      expect(q.options).toHaveLength(4);
      const n = Number(q.options[q.answer].match(/(\d+) 张/)?.[1] ?? 0);
      expect(q.outs).toHaveLength(n);
    }
  });
  it('认对手 has one right answer among distinct types', () => {
    const r = rng(3);
    for (let i = 0; i < 300; i++) {
      const q = oppReadQuestion(r);
      expect(new Set(q.options).size).toBe(4);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(OPP_TYPES.some((o) => o.name === q.options[q.answer])).toBe(true);
    }
  });
});
