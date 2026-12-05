import { describe, expect, it } from 'vitest';
import { applyAction, startHand } from '../engine/game';
import { gradeGuess, newRound } from './blind';
import { addToHud, hudLine } from './hud';

describe('HUD', () => {
  it('counts VPIP, PFR and 3Bet chances from the preflop actions', () => {
    // Button seat 0: SB 1, BB 2, UTG 3, HJ 4, CO 5.
    const g = startHand(Array.from({ length: 6 }, (_, i) => ({ name: `p${i}`, stack: 10000 })), 0, 50, 100, 1);
    applyAction(g, { type: 'raise', to: 250 }); // UTG opens
    applyAction(g, { type: 'call' }); // HJ calls: faced one raise, did not 3-bet
    applyAction(g, { type: 'fold' }); // CO
    applyAction(g, { type: 'raise', to: 800 }); // BTN 3-bets
    applyAction(g, { type: 'fold' }); // SB
    applyAction(g, { type: 'fold' }); // BB
    const h = addToHud({}, g);
    expect([h[3].vpip, h[3].pfr]).toEqual([1, 1]);
    expect([h[4].vpip, h[4].pfr, h[4].tbOpp, h[4].tb]).toEqual([1, 0, 1, 0]);
    expect([h[0].vpip, h[0].pfr, h[0].tbOpp, h[0].tb]).toEqual([1, 1, 1, 1]);
    expect([h[5].vpip, h[5].tbOpp]).toEqual([0, 1]);
    expect(h[2].vpip).toBe(0); // the big blind alone is not voluntary
    expect(h[3].tbOpp).toBe(0); // the opener never faced a single raise before acting first
    expect(hudLine(h[0])).toBe('100/100');
  });
});

describe('盲猜', () => {
  it('deals at least three different types', () => {
    for (let i = 0; i < 200; i++) expect(new Set(newRound().styles).size).toBeGreaterThanOrEqual(3);
  });
  it('counts station and fish as close to each other', () => {
    expect(gradeGuess('station', 'fish')).toBe('close');
    expect(gradeGuess('tag', 'tag')).toBe('right');
    expect(gradeGuess('nit', 'lag')).toBe('wrong');
    expect(gradeGuess('', 'lag')).toBe('none');
  });
});
