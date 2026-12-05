import { equityVsRandom, preflopPercentile } from '../engine/equity';
import { GameState, legalActions, PlayerAction, positionName, potSize } from '../engine/game';

export type BotStyle = 'tag' | 'lag' | 'nit' | 'station' | 'fish';

export interface BotProfile {
  label: string;
  desc: string;
  /** Multiplier on the standard opening ranges. */
  loose: number;
  /** Share of hands (top x%) to 3-bet with. */
  threeBet: number;
  /** Share of hands (top x%) to flat-call a single raise with. */
  callRaise: number;
  /** How often to bet/raise for value or semi-bluff (0..1). */
  aggression: number;
  /** Bluff frequency when checked to. */
  bluff: number;
  /** Extra equity the bot is willing to "give up" when calling (calling station > 0). */
  callLoose: number;
  /** Chance to limp instead of folding a marginal hand preflop. */
  limp: number;
}

export const BOT_PROFILES: Record<BotStyle, BotProfile> = {
  tag: { label: 'TAG', desc: '标准好牌手：入池紧，入池后积极下注', loose: 1, threeBet: 0.05, callRaise: 0.12, aggression: 0.7, bluff: 0.18, callLoose: 0, limp: 0 },
  lag: { label: 'LAG', desc: '玩很多手牌，经常加注和诈唬', loose: 1.5, threeBet: 0.09, callRaise: 0.18, aggression: 0.85, bluff: 0.32, callLoose: 0.03, limp: 0 },
  nit: { label: 'Nit', desc: '只玩大牌，很少诈唬，下注就要小心', loose: 0.65, threeBet: 0.025, callRaise: 0.07, aggression: 0.45, bluff: 0.05, callLoose: -0.04, limp: 0 },
  station: { label: 'Station', desc: '什么都跟，很少主动加注，别诈唬他', loose: 1.4, threeBet: 0.02, callRaise: 0.35, aggression: 0.25, bluff: 0.04, callLoose: 0.12, limp: 0.5 },
  fish: { label: 'Fish', desc: '松散随意，常常平跟入池，打法不稳定', loose: 1.8, threeBet: 0.03, callRaise: 0.3, aggression: 0.35, bluff: 0.12, callLoose: 0.08, limp: 0.6 },
};

/** Baseline 6-max 100bb open-raise ranges (share of all hands). */
export const OPEN_RANGE: Record<string, number> = { UTG: 0.15, HJ: 0.19, CO: 0.27, BTN: 0.45, SB: 0.38, BB: 0.12 };

const roundTo = (x: number, unit: number) => Math.max(unit, Math.round(x / unit) * unit);

export function decide(g: GameState, style: BotStyle): PlayerAction {
  const seat = g.toAct!;
  const p = g.players[seat];
  const prof = BOT_PROFILES[style];
  const legal = legalActions(g)!;
  const rnd = Math.random();
  const pos = positionName(seat, g.button, g.players.length);
  const pot = potSize(g);
  const unit = g.sb;
  const raise = (to: number): PlayerAction => {
    if (!legal.canRaise) return legal.callAmount > 0 ? { type: 'call' } : { type: 'check' };
    let t = roundTo(to, unit);
    // If the raise commits most of the stack, just go all-in.
    if (t >= legal.maxTo * 0.45) t = legal.maxTo;
    return { type: 'raise', to: Math.max(legal.minTo, Math.min(t, legal.maxTo)) };
  };
  const passive = (): PlayerAction => (legal.canCheck ? { type: 'check' } : { type: 'fold' });

  if (g.street === 'preflop') {
    const pct = preflopPercentile(p.hole[0], p.hole[1]);
    const raises = g.actions.filter((a) => a.street === 'preflop' && (a.type === 'raise' || a.type === 'bet')).length;
    const limpers = g.actions.filter((a) => a.street === 'preflop' && a.type === 'call').length;

    if (raises === 0) {
      if (legal.canCheck) {
        // Big blind, limped pot.
        return pct <= 0.04 + 0.08 * prof.aggression ? raise(g.bb * (3 + limpers)) : { type: 'check' };
      }
      const range = OPEN_RANGE[pos] * prof.loose * (limpers ? 0.8 : 1);
      if (pct <= range) {
        // Passive players limp most of what they play and raise only their best hands.
        if (prof.limp && pct > 0.05 && rnd < Math.min(0.9, prof.limp * 1.5)) return { type: 'call' };
        return raise(g.bb * (pos === 'SB' ? 3 : 2.5) + limpers * g.bb);
      }
      if (prof.limp && pct <= range * 1.6 && rnd < prof.limp) return { type: 'call' };
      return passive();
    }

    const bbDiscount = pos === 'BB' ? 1.5 : 1;
    if (raises === 1) {
      if (pct <= prof.threeBet) return raise(g.currentBet * (pos === 'SB' || pos === 'BB' ? 3.5 : 3));
      if (pct <= prof.callRaise * bbDiscount) return { type: 'call' };
      // Occasional light 3-bet bluff.
      if (pct <= 0.35 && rnd < prof.bluff * 0.15) return raise(g.currentBet * 3);
      return passive();
    }
    // Facing a 3-bet or more.
    const potOdds = legal.callAmount / (pot + legal.callAmount);
    if (pct <= 0.02 + prof.threeBet * 0.1) return raise(g.currentBet * 2.3);
    if (pct <= 0.05 + prof.callLoose * 0.3 || (potOdds < 0.2 && pct <= 0.12)) return { type: 'call' };
    return passive();
  }

  // ---------- Postflop ----------
  const opponents = g.players.filter((o) => !o.folded && o.seat !== seat).length;
  const eq = equityVsRandom(p.hole, g.board, opponents, 300);

  if (legal.callAmount === 0) {
    const valueLine = 0.62 + 0.04 * (opponents - 1);
    if (eq > valueLine && rnd < 0.55 + prof.aggression * 0.45) return raise(pot * (0.5 + Math.random() * 0.3));
    if (eq > 0.45 && rnd < prof.aggression * 0.35) return raise(pot * 0.5);
    if (rnd < prof.bluff && opponents <= 2) return raise(pot * 0.45);
    return { type: 'check' };
  }

  const toCall = legal.callAmount;
  const potOdds = toCall / (pot + toCall);
  // Betting ranges are stronger than random hands: discount our equity by the bet size.
  const eqAdj = eq - 0.12 * Math.min(toCall / Math.max(pot - toCall, 1), 1.5) * (1 - prof.callLoose * 3);
  if (eqAdj > 0.8 || (eqAdj > 0.66 && rnd < prof.aggression * 0.45)) return raise(g.currentBet * 2.5 + (pot - g.currentBet) * 0.3);
  if (eqAdj >= potOdds - prof.callLoose) return { type: 'call' };
  if (rnd < prof.bluff * 0.12 && legal.canRaise) return raise(g.currentBet * 2.5);
  return { type: 'fold' };
}
