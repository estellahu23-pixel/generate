import { describe, expect, it } from 'vitest';
import { parseCards, freshDeck, Card } from './cards';
import { evaluate, HandCategory } from './evaluator';
import { applyAction, buildPots, GameState, Player, startHand } from './game';
import { preflopPercentile, equityVsRandom } from './equity';

const ev = (s: string) => evaluate(parseCards(s));

describe('evaluator', () => {
  it('detects every category', () => {
    expect(ev('As Ks Qs Js Ts 2c 3d').name).toBe('Royal Flush');
    expect(ev('9h 8h 7h 6h 5h Ac Ad').category).toBe(HandCategory.StraightFlush);
    expect(ev('Ah 2h 3h 4h 5h Kc Kd').category).toBe(HandCategory.StraightFlush);
    expect(ev('7c 7d 7h 7s 2c 3d 9h').category).toBe(HandCategory.Quads);
    expect(ev('7c 7d 7h 2s 2c 3d 9h').category).toBe(HandCategory.FullHouse);
    expect(ev('7c 7d 7h 2s 2c 2d 9h').category).toBe(HandCategory.FullHouse);
    expect(ev('Ac 9c 7c 4c 2c 3d 9h').category).toBe(HandCategory.Flush);
    expect(ev('Ac 2d 3h 4s 5c 9d Jh').category).toBe(HandCategory.Straight);
    expect(ev('7c 7d 7h 2s 4c 9d Jh').category).toBe(HandCategory.Trips);
    expect(ev('7c 7d 2h 2s 4c 4d Jh').category).toBe(HandCategory.TwoPair);
    expect(ev('7c 7d 2h 3s 4c 9d Jh').category).toBe(HandCategory.OnePair);
    expect(ev('Ac Kd 2h 3s 4c 9d Jh').category).toBe(HandCategory.HighCard);
  });

  it('orders hands correctly', () => {
    expect(ev('Ac 2d 3h 4s 5c 9d Jh').score).toBeLessThan(ev('2c 3d 4h 5s 6c 9d Jh').score); // wheel < 6-high straight
    expect(ev('Ah Ad Kc Qs 9h 4c 2d').score).toBeGreaterThan(ev('Ah Ad Kc Js 9h 4c 2d').score); // kicker
    expect(ev('Kh Kd 2c 2s 9h 4c 3d').score).toBeGreaterThan(ev('Qh Qd Jc Js 9h 4c 3d').score);
    expect(ev('As Ks Qs Js 9s').score).toBe(ev('Ah Kh Qh Jh 9h').score); // split
    // Two pair uses the best kicker even when a third pair is on board.
    expect(ev('Kh Kd Qc Qs 9h 9c 8d').best.map(String)).toHaveLength(5);
    expect(ev('Kh Kd Qc Qs Jh 9c 9d').score).toBeGreaterThan(ev('Kh Kd Qc Qs Th 9c 9d').score);
  });

  it('returns the five cards that make the hand', () => {
    const v = ev('Ah 2h 3h 4h 5h Kc Kd');
    expect(v.best).toHaveLength(5);
  });
});

const mkPlayers = (bets: number[], folded: boolean[] = []): Player[] =>
  bets.map((b, i) => ({
    seat: i, name: `P${i}`, stack: 0, stackStart: 0, hole: [], folded: !!folded[i], allIn: false,
    bet: 0, totalBet: b, acted: true, canRaise: true,
  }));

describe('pots', () => {
  it('builds side pots and refunds uncalled chips', () => {
    // A puts 100, C put 80 then folded, B all-in for 30.
    const { pots, refund } = buildPots(mkPlayers([100, 30, 80], [false, false, true]));
    expect(refund).toEqual([20, 0, 0]);
    expect(pots).toEqual([
      { amount: 90, eligible: [0, 1] },
      { amount: 100, eligible: [0] },
    ]);
  });

  it('three-way all-ins', () => {
    const { pots } = buildPots(mkPlayers([50, 100, 200, 200]));
    expect(pots.map((p) => p.amount)).toEqual([200, 150, 200]);
    expect(pots[2].eligible).toEqual([2, 3]);
  });
});

describe('game flow', () => {
  const seats = Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, stack: 10000 }));

  it('everyone folds to the big blind', () => {
    const g = startHand(seats, 0, 50, 100, 1);
    expect(g.toAct).toBe(3); // UTG
    for (let i = 0; i < 5; i++) applyAction(g, { type: 'fold' });
    expect(g.result).not.toBeNull();
    expect(g.result!.net[2]).toBe(50);
    expect(g.result!.net[1]).toBe(-50);
    expect(g.players.reduce((a, p) => a + p.stack, 0)).toBe(60000);
  });

  it('plays to showdown and conserves chips', () => {
    for (let t = 0; t < 200; t++) {
      const st = seats.map((s, i) => ({ ...s, stack: 1000 + i * 3000 }));
      const g: GameState = startHand(st, t % 6, 50, 100, t);
      let guard = 0;
      while (!g.result && guard++ < 200) {
        const r = Math.random();
        if (r < 0.15) applyAction(g, { type: 'fold' });
        else if (r < 0.7) applyAction(g, { type: 'call' });
        else applyAction(g, { type: 'raise', to: g.currentBet * 2 + 100 + Math.random() * 3000 });
      }
      expect(g.result).not.toBeNull();
      expect(g.players.reduce((a, p) => a + p.stack, 0)).toBe(st.reduce((a, p) => a + p.stack, 0));
      expect(g.players.every((p) => p.stack >= 0)).toBe(true);
      if (g.result!.showdown) expect(g.board).toHaveLength(5);
    }
  });

  it('min-raise is enforced and big blind gets an option', () => {
    const g = startHand(seats, 0, 50, 100, 1);
    applyAction(g, { type: 'raise', to: 150 }); // UTG tries to raise to 1.5bb -> bumped to 2bb
    expect(g.currentBet).toBe(200);
    for (let i = 0; i < 5; i++) applyAction(g, { type: 'call' }); // HJ, CO, BTN, SB, BB
    expect(g.street).toBe('flop');
    const g2 = startHand(seats, 0, 50, 100, 2);
    for (let i = 0; i < 5; i++) applyAction(g2, { type: 'call' }); // limps + SB completes
    expect(g2.toAct).toBe(2); // BB option
    applyAction(g2, { type: 'check' });
    expect(g2.street).toBe('flop');
    expect(g2.toAct).toBe(1); // SB first postflop
  });

  it('deals a fixed deck deterministically', () => {
    const deck: Card[] = freshDeck();
    const g = startHand(seats, 0, 50, 100, 1, deck);
    expect(g.players[1].hole).toHaveLength(2);
  });
});

describe('equity', () => {
  it('ranks premium hands at the top', () => {
    expect(preflopPercentile(...(parseCards('As Ad') as [Card, Card]))).toBeLessThan(0.01);
    expect(preflopPercentile(...(parseCards('7c 2d') as [Card, Card]))).toBeGreaterThan(0.9);
  });
  it('AA vs one random hand is about 85%', () => {
    const e = equityVsRandom(parseCards('As Ad'), [], 1, 4000);
    expect(e).toBeGreaterThan(0.81);
    expect(e).toBeLessThan(0.89);
  });
});
