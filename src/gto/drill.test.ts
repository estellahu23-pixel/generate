import { describe, expect, it } from 'vitest';
import { rankOf, suitOf } from '../engine/cards';
import { cardsFor, edgeHands, emptyStats, grade, nextQuestion, recordAnswer, weakSpots } from './drill';
import { freqOf, SPOT_BY_ID } from './ranges';

const seq = (xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

describe('drill', () => {
  it('builds hole cards that match the label', () => {
    for (let i = 0; i < 50; i++) {
      const [a, b] = cardsFor('AKs');
      expect([rankOf(a), rankOf(b)]).toEqual([12, 11]);
      expect(suitOf(a)).toBe(suitOf(b));
      const [c, d] = cardsFor('77');
      expect(rankOf(c)).toBe(rankOf(d));
      expect(suitOf(c)).not.toBe(suitOf(d));
      const [e, f] = cardsFor('T9o');
      expect(suitOf(e)).not.toBe(suitOf(f));
    }
  });

  it('grades main, minority and never-played actions', () => {
    const s = SPOT_BY_ID.get('rfi-UTG')!;
    expect(grade(s, 'AA', 'raise')).toBe('correct');
    expect(grade(s, 'AA', 'fold')).toBe('wrong');
    expect(grade(s, '72o', 'fold')).toBe('correct');
    // 98s is a 50/50 mix at UTG: either answer is correct.
    expect(freqOf(s, '98s').raise).toBe(0.5);
    expect(grade(s, '98s', 'raise')).toBe('correct');
    expect(grade(s, '98s', 'fold')).toBe('correct');
    // QJo opens 30%: raising is a minority play, not a miss.
    expect(grade(s, 'QJo', 'raise')).toBe('mixed');
  });

  it('edge pool skips no-brainers', () => {
    const edge = edgeHands(SPOT_BY_ID.get('rfi-UTG')!);
    expect(edge).not.toContain('AA');
    expect(edge).not.toContain('72o');
    expect(edge).toContain('98s');
  });

  it('respects the locked spot and avoids an immediate repeat', () => {
    const opts = { kinds: ['rfi' as const], pool: 'edge' as const, spotId: 'vs-BB-BTN' };
    let prev = null;
    for (let i = 0; i < 30; i++) {
      const q = nextQuestion(opts, emptyStats(), prev);
      expect(q.spotId).toBe('vs-BB-BTN');
      if (prev) expect(`${q.spotId}${q.hand}`).not.toBe(`${prev.spotId}${prev.hand}`);
      prev = q;
    }
  });

  it('records misses, clears them once answered right, and draws from them', () => {
    const q = { spotId: 'rfi-CO', hand: 'K9o', cards: cardsFor('K9o') };
    let s = recordAnswer(emptyStats(), q, 'wrong', 0, 1);
    expect(s.mistakes).toHaveLength(1);
    expect(s.total).toBe(1);
    const again = nextQuestion({ kinds: ['rfi'], pool: 'mistakes' }, s, null, seq([0.1]));
    expect(again.hand).toBe('K9o');
    s = recordAnswer(s, q, 'correct', 1, 2);
    expect(s.mistakes).toHaveLength(0);
    expect(s.correct).toBe(1);
    expect(s.bySpot['rfi-CO']).toEqual({ n: 2, ok: 1 });
  });

  it('lists weak spots after enough answers', () => {
    let s = emptyStats();
    const q = { spotId: 'vs-SB-BTN', hand: 'K7s', cards: cardsFor('K7s') };
    for (let i = 0; i < 6; i++) s = recordAnswer(s, q, i < 4 ? 'wrong' : 'correct', 0);
    expect(weakSpots(s)[0].spot.id).toBe('vs-SB-BTN');
  });
});
