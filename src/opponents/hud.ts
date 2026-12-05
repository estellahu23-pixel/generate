import type { GameState } from '../engine/game';

/*
 * HUD: the standard tracking stats, counted from finished hands at the table.
 *
 * VPIP  voluntarily put money in preflop (call, bet or raise; blinds alone do not count)
 * PFR   raised preflop
 * 3Bet  re-raised when facing exactly one raise preflop, out of the times they faced one
 * AF    aggression factor after the flop: (bets + raises) / calls
 */

export interface SeatStats {
  hands: number;
  vpip: number;
  pfr: number;
  /** Times they faced exactly one preflop raise and could act, and times they 3-bet then. */
  tbOpp: number;
  tb: number;
  /** Postflop bets + raises, and calls. */
  agg: number;
  calls: number;
  /** Hands that went to showdown with them still in. */
  sd: number;
  sawFlop: number;
}

export type Hud = Record<number, SeatStats>;

export const emptyStats = (): SeatStats => ({ hands: 0, vpip: 0, pfr: 0, tbOpp: 0, tb: 0, agg: 0, calls: 0, sd: 0, sawFlop: 0 });

/** Add one finished hand to the HUD. */
export function addToHud(hud: Hud, g: GameState): Hud {
  const out: Hud = { ...hud };
  const pre = g.actions.filter((a) => a.street === 'preflop' && a.type !== 'post');
  const post = g.actions.filter((a) => a.street !== 'preflop');
  for (const p of g.players) {
    const s = { ...(out[p.seat] ?? emptyStats()) };
    s.hands++;
    const mine = pre.filter((a) => a.seat === p.seat);
    if (mine.some((a) => a.type === 'call' || a.type === 'raise' || a.type === 'bet')) s.vpip++;
    if (mine.some((a) => a.type === 'raise' || a.type === 'bet')) s.pfr++;
    // First decision facing exactly one raise.
    let raises = 0;
    for (const a of pre) {
      if (a.seat === p.seat && raises === 1) {
        s.tbOpp++;
        if (a.type === 'raise') s.tb++;
        break;
      }
      if (a.seat === p.seat && raises > 1) break;
      if (a.type === 'raise' || a.type === 'bet') raises++;
    }
    const pp = post.filter((a) => a.seat === p.seat);
    s.agg += pp.filter((a) => a.type === 'bet' || a.type === 'raise').length;
    s.calls += pp.filter((a) => a.type === 'call').length;
    const flopSeen = g.board.length >= 3 && !pre.some((a) => a.seat === p.seat && a.type === 'fold') && post.length > 0;
    if (flopSeen) {
      s.sawFlop++;
      if (g.result?.showdown && !p.folded) s.sd++;
    }
    out[p.seat] = s;
  }
  return out;
}

export const rate = (x: number, n: number) => (n ? Math.round((x / n) * 100) : null);
export const af = (s: SeatStats) => (s.calls ? +(s.agg / s.calls).toFixed(1) : s.agg ? Infinity : null);

/** Compact HUD line: VPIP/PFR, e.g. 「24/18」. */
export function hudLine(s: SeatStats | undefined): string {
  if (!s || !s.hands) return '–/–';
  return `${rate(s.vpip, s.hands)}/${rate(s.pfr, s.hands)}`;
}

/** Fewer hands than this and the numbers say very little. */
export const MIN_HANDS = 30;
