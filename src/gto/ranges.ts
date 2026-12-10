import { RANKS } from '../engine/cards';
import { GameState, LoggedAction, positionName } from '../engine/game';
import { CALL_BB, CALL_SB, PUSH } from './pushfold-data';
import { depthFor, depthSpots } from './depth';

/*
 * Simplified 6-max, 100bb cash-game preflop charts.
 *
 * These are approximations of common solver outputs (2.5BB opens, SB opens 3BB,
 * ~3x in-position 3-bets, ~4x out-of-position 3-bets, ~2.2x 4-bets), rounded to
 * easy-to-learn frequencies. They are a study aid, not an exact solver solution.
 *
 * Range syntax: comma-separated tokens, each optionally followed by ":freq" (0..1).
 *   "QQ+"      pairs QQ..AA          "K9s+"   K9s, KTs, KJs, KQs
 *   "88-55"    88, 77, 66, 55        "A9s-A6s" same high card, kicker 9..6
 *   "T9s-54s"  connectors stepping down together
 * When a hand appears twice in one action string, the later token wins.
 */

export type Position = 'UTG' | 'UTG+1' | 'UTG+2' | 'LJ' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB';
export const POSITIONS: Position[] = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
/** Full-ring (9-handed) positions, first to act first. */
export const POSITIONS_9: Position[] = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

/**
 * rfi9: full-ring opens; iso: facing one limper (live cash games); bvb: blind vs blind with SB limps;
 * push: short-stack all-in or fold; callpush: calling an all-in from the blinds.
 */
export type SpotKind = 'rfi' | 'vsOpen' | 'vs3bet' | 'rfi9' | 'iso' | 'bvb' | 'push' | 'callpush';
export const SHORT_KINDS: SpotKind[] = ['push', 'callpush'];
export const LIVE_KINDS: SpotKind[] = ['rfi9', 'iso'];
/** Kinds that have 40BB and 200BB versions. */
export const DEPTH_KINDS: SpotKind[] = ['rfi', 'vsOpen', 'vs3bet'];

export interface Freq { raise: number; call: number; fold: number }

export interface Spot {
  id: string;
  kind: SpotKind;
  hero: Position;
  /** The opener for vsOpen spots. */
  villain?: Position;
  title: string;
  raiseLabel: string;
  callLabel: string;
  sizing: string;
  note?: string;
  raise: Map<string, number>;
  call: Map<string, number>;
  /** Short-stack charts: effective stack in BB and whether a 1BB big-blind ante is in play. */
  stack?: number;
  ante?: boolean;
  /** 40BB / 200BB versions of the 6-max charts (see depth.ts); unset means 100BB. */
  depth?: 40 | 200;
}

const R = (ch: string) => {
  const i = RANKS.indexOf(ch.toUpperCase());
  if (i < 0) throw new Error(`Bad rank: ${ch}`);
  return i;
};
const label = (hi: number, lo: number, kind: '' | 's' | 'o') => RANKS[hi] + RANKS[lo] + (hi === lo ? '' : kind);

function parseHand(t: string): { hi: number; lo: number; kind: '' | 's' | 'o' } {
  const hi = R(t[0]), lo = R(t[1]);
  const kind = (t[2] ?? '') as '' | 's' | 'o';
  if (hi < lo) throw new Error(`Write the high card first: ${t}`);
  if (hi !== lo && kind !== 's' && kind !== 'o') throw new Error(`Need s/o: ${t}`);
  return { hi, lo, kind };
}

function expand(token: string): string[] {
  if (token.endsWith('+')) {
    const h = parseHand(token.slice(0, -1));
    const out: string[] = [];
    if (h.hi === h.lo) for (let r = h.hi; r <= 12; r++) out.push(label(r, r, ''));
    else for (let lo = h.lo; lo < h.hi; lo++) out.push(label(h.hi, lo, h.kind));
    return out;
  }
  if (token.includes('-')) {
    const [a, b] = token.split('-').map(parseHand);
    const out: string[] = [];
    if (a.hi === a.lo && b.hi === b.lo) {
      for (let r = a.hi; r >= b.hi; r--) out.push(label(r, r, ''));
    } else if (a.hi === b.hi) {
      for (let lo = a.lo; lo >= b.lo; lo--) out.push(label(a.hi, lo, a.kind));
    } else {
      const gap = a.hi - a.lo;
      if (b.hi - b.lo !== gap) throw new Error(`Uneven range: ${token}`);
      for (let hi = a.hi; hi >= b.hi; hi--) out.push(label(hi, hi - gap, a.kind));
    }
    if (!out.length) throw new Error(`Empty range: ${token}`);
    return out;
  }
  const h = parseHand(token);
  return [label(h.hi, h.lo, h.kind)];
}

export function parseRange(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const raw of s.split(',')) {
    const t = raw.trim();
    if (!t) continue;
    const [body, f] = t.split(':');
    const freq = f === undefined ? 1 : Number(f);
    if (!(freq >= 0 && freq <= 1)) throw new Error(`Bad frequency: ${t}`);
    for (const h of expand(body)) m.set(h, freq);
  }
  return m;
}

/** 13x13 grid order: row/col 0 = A. Upper-right suited, lower-left offsuit. */
export function gridLabel(row: number, col: number): string {
  const a = 12 - row, b = 12 - col;
  if (a === b) return label(a, a, '');
  return a > b ? label(a, b, 's') : label(b, a, 'o');
}

export const ALL_HANDS: string[] = Array.from({ length: 169 }, (_, i) => gridLabel(Math.floor(i / 13), i % 13));

export const combosOf = (h: string) => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12);

export function freqOf(spot: Spot, hand: string): Freq {
  const raise = spot.raise.get(hand) ?? 0;
  const call = spot.call.get(hand) ?? 0;
  return { raise, call, fold: Math.max(0, 1 - raise - call) };
}

/** Share of all 1326 combos in each action. */
export function spotTotals(spot: Spot): Freq {
  let raise = 0, call = 0;
  for (const h of ALL_HANDS) {
    const f = freqOf(spot, h);
    raise += f.raise * combosOf(h);
    call += f.call * combosOf(h);
  }
  return { raise: raise / 1326, call: call / 1326, fold: 1 - (raise + call) / 1326 };
}

// ---------------- Data ----------------

interface RawSpot {
  kind: SpotKind; hero: Position; villain?: Position; raise: string; call?: string; note?: string;
  /** Everything that continues; the call (limp) share is whatever of it isn't raised. */
  play?: string;
}

const RFI: RawSpot[] = [
  { kind: 'rfi', hero: 'UTG', raise: '44+, 33:0.5, 22:0.5, A2s+, K9s+, QTs+, Q9s:0.5, JTs, J9s:0.5, T9s, 98s:0.5, 87s:0.5, 76s:0.5, ATo+, KJo+, QJo:0.3' },
  { kind: 'rfi', hero: 'HJ', raise: '33+, 22:0.5, A2s+, K7s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, 65s:0.5, ATo+, A9o:0.3, KTo+, QJo, QTo:0.3, JTo:0.3' },
  { kind: 'rfi', hero: 'CO', raise: '22+, A2s+, K5s+, Q8s+, Q7s:0.5, J8s+, T8s+, T7s:0.5, 97s+, 86s+, 75s+, 65s, 64s:0.5, 54s, A8o+, A5o:0.5, KTo+, K9o:0.3, QTo+, JTo, T9o:0.3' },
  { kind: 'rfi', hero: 'BTN', raise: '22+, A2s+, K2s+, Q4s+, Q3s:0.5, J6s+, J5s:0.5, T6s+, 96s+, 85s+, 75s+, 74s:0.5, 64s+, 53s+, 43s:0.5, A2o+, K8o+, K7o:0.5, Q9o+, Q8o:0.5, J8o+, T8o+, 98o, 87o:0.3' },
  {
    kind: 'rfi', hero: 'SB',
    raise: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 53s:0.5, A2o+, K9o+, K8o:0.5, QTo+, Q9o:0.5, J9o+, T9o:0.5',
    note: 'Solver 在 SB 会混合 Limp；这里用简化的 Raise-or-Fold 打法，更容易学，也不会亏多少。想学 Limp 打法，看「盲注对抗」里的「SB Limp 打法」。',
  },
];

const VS_OPEN: RawSpot[] = [
  { kind: 'vsOpen', hero: 'HJ', villain: 'UTG',
    raise: 'QQ+, AKs, AKo, JJ:0.4, AQs:0.4, A5s:0.5, A4s:0.4, KQs:0.3, AQo:0.25',
    call: 'JJ:0.6, TT, 99, 88:0.5, 77:0.3, AQs:0.6, AJs, ATs:0.5, KQs:0.7, KJs:0.5, QJs:0.5, JTs:0.5, T9s:0.3, AQo:0.4' },
  { kind: 'vsOpen', hero: 'CO', villain: 'UTG',
    raise: 'QQ+, AKs, AKo, JJ:0.4, AQs:0.5, A5s:0.6, A4s:0.4, KQs:0.3, KJs:0.2, AQo:0.3',
    call: 'JJ:0.6, TT, 99, 88, 77:0.5, 66:0.3, AQs:0.5, AJs, ATs, KQs:0.7, KJs:0.6, QJs:0.7, JTs:0.7, T9s:0.5, 98s:0.3, AQo:0.5' },
  { kind: 'vsOpen', hero: 'CO', villain: 'HJ',
    raise: 'JJ+, AKs, AQs, AKo, TT:0.4, AJs:0.4, A5s, A4s:0.6, A3s:0.3, KQs:0.5, KJs:0.3, QJs:0.2, AQo:0.5',
    call: 'TT:0.6, 99, 88, 77:0.6, 66:0.4, 55:0.3, AJs:0.6, ATs, A9s:0.3, KQs:0.5, KJs:0.7, KTs:0.5, QJs:0.8, QTs:0.4, JTs, T9s:0.6, 98s:0.4, 87s:0.3, AQo:0.5, AJo:0.3' },
  { kind: 'vsOpen', hero: 'BTN', villain: 'UTG',
    raise: 'QQ+, AKs, AKo, JJ:0.3, AQs:0.4, A5s:0.5, A4s:0.4, KQs:0.3, KJs:0.2, 76s:0.2, 65s:0.2, AQo:0.3',
    call: 'JJ:0.7, TT-66, 55:0.6, 44:0.4, 33:0.3, 22:0.3, AQs:0.6, AJs, ATs, A9s:0.5, KQs:0.7, KJs:0.8, KTs, QJs, QTs:0.7, JTs, T9s, 98s, 87s:0.7, 76s:0.5, 65s:0.4, AQo:0.7, AJo:0.3, KQo:0.4' },
  { kind: 'vsOpen', hero: 'BTN', villain: 'HJ',
    raise: 'JJ+, AKs, AQs, AKo, TT:0.3, AJs:0.4, A5s:0.7, A4s:0.6, A3s:0.3, KQs:0.4, KJs:0.3, QJs:0.2, 76s:0.25, 65s:0.25, AQo:0.5',
    call: 'TT:0.7, 99-55, 44:0.6, 33:0.5, 22:0.5, AJs:0.6, ATs, A9s, A8s:0.5, A7s:0.3, KQs:0.6, KJs:0.7, KTs, K9s:0.5, QJs:0.8, QTs, Q9s:0.4, JTs, J9s:0.6, T9s, T8s:0.5, 98s, 97s:0.3, 87s, 76s:0.75, 65s:0.75, 54s:0.5, AQo:0.5, AJo:0.6, KQo:0.6, KJo:0.3' },
  { kind: 'vsOpen', hero: 'BTN', villain: 'CO',
    raise: 'TT+, 99:0.3, AKs, AQs, AJs:0.6, A5s, A4s, A3s:0.5, A2s:0.3, KQs:0.6, KJs:0.5, KTs:0.3, K9s:0.3, QJs:0.4, JTs:0.3, T9s:0.2, 65s:0.3, 54s:0.3, AKo, AQo:0.7, AJo:0.3, KQo:0.3',
    call: '99:0.7, 88-44, 33:0.7, 22:0.7, AJs:0.4, ATs, A9s, A8s, A7s:0.6, A6s:0.5, KQs:0.4, KJs:0.5, KTs:0.7, K9s:0.6, QJs:0.6, QTs, Q9s:0.6, JTs:0.7, J9s, T9s:0.8, T8s:0.6, 98s, 97s:0.5, 87s, 86s:0.3, 76s, 65s:0.7, 54s:0.5, AQo:0.3, AJo:0.6, ATo:0.4, KQo:0.7, KJo:0.4, QJo:0.3' },
  { kind: 'vsOpen', hero: 'SB', villain: 'UTG',
    raise: 'QQ+, AKs, AKo, JJ:0.7, TT:0.4, AQs, AJs:0.5, A5s:0.5, A4s:0.4, KQs:0.6, KJs:0.3, QJs:0.2, AQo:0.5',
    note: 'SB 面对 Open 用 3Bet-or-Fold：位置最差，平跟会被 BB 挤压，还要在没有位置的情况下打完整手牌。' },
  { kind: 'vsOpen', hero: 'SB', villain: 'HJ',
    raise: 'JJ+, TT:0.7, 99:0.4, AKs, AQs, AJs, ATs:0.5, A5s:0.7, A4s:0.6, A3s:0.3, KQs, KJs:0.5, KTs:0.3, QJs:0.4, JTs:0.3, AKo, AQo:0.8, AJo:0.3, KQo:0.3',
    note: 'SB 面对 Open 用 3Bet-or-Fold。' },
  { kind: 'vsOpen', hero: 'SB', villain: 'CO',
    raise: 'TT+, 99:0.7, 88:0.5, 77:0.3, AKs, AQs, AJs, ATs, A9s:0.4, A5s, A4s, A3s:0.6, A2s:0.4, KQs, KJs, KTs:0.6, K9s:0.3, QJs:0.8, QTs:0.5, JTs:0.6, T9s:0.4, 98s:0.3, 87s:0.2, AKo, AQo, AJo:0.6, ATo:0.3, KQo:0.6, KJo:0.3',
    note: 'SB 面对 Open 用 3Bet-or-Fold。' },
  { kind: 'vsOpen', hero: 'SB', villain: 'BTN',
    raise: '88+, 77:0.7, 66:0.5, 55:0.4, 44:0.3, A2s+, K8s+, K7s:0.5, K6s:0.4, K5s:0.4, Q9s+, Q8s:0.5, J9s+, J8s:0.4, T8s+, 97s+, 86s:0.4, 87s, 76s, 65s:0.6, 54s:0.5, ATo+, A9o:0.5, A8o:0.3, A5o:0.3, KTo+, K9o:0.3, QJo, QTo:0.5, JTo:0.5',
    note: 'SB 面对 BTN Open 用 3Bet-or-Fold，范围要宽，因为 BTN 开得很宽。' },
  { kind: 'vsOpen', hero: 'BB', villain: 'UTG',
    raise: 'QQ+, AKs, AKo, JJ:0.3, AQs:0.3, A5s:0.4, A4s:0.3, KQs:0.2',
    call: 'JJ:0.7, TT-22, AQs:0.7, AJs-A6s, A5s:0.6, A4s:0.7, A3s, A2s, KQs:0.8, KJs-K6s, QJs-Q8s, JTs-J8s, T9s, T8s, 98s, 97s, 87s, 86s, 76s, 75s, 65s, 64s, 54s, AQo, AJo, ATo:0.5, KQo, KJo:0.5, QJo:0.3' },
  { kind: 'vsOpen', hero: 'BB', villain: 'HJ',
    raise: 'QQ+, AKs, AKo, JJ:0.5, TT:0.2, AQs:0.5, AJs:0.3, A5s:0.5, A4s:0.4, KQs:0.3, KJs:0.2, 76s:0.15, 65s:0.15, AQo:0.3',
    call: 'JJ:0.5, TT:0.8, 99-22, AQs:0.5, AJs:0.7, ATs-A6s, A5s:0.5, A4s:0.6, A3s, A2s, KQs:0.7, KJs:0.8, KTs-K5s, QJs-Q7s, JTs-J7s, T9s-T7s, 98s-96s, 87s-85s, 76s:0.85, 75s, 65s:0.85, 64s, 54s, 53s:0.5, 43s:0.3, AQo:0.7, AJo, ATo, A9o:0.4, KQo, KJo, KTo:0.5, QJo, QTo:0.4, JTo:0.5' },
  { kind: 'vsOpen', hero: 'BB', villain: 'CO',
    raise: 'JJ+, TT:0.4, AKs, AQs, AJs:0.5, A5s:0.6, A4s:0.5, A3s:0.3, KQs:0.5, KJs:0.3, K9s:0.15, QJs:0.2, 65s:0.2, 54s:0.2, AKo, AQo:0.6, AJo:0.2',
    call: 'TT:0.6, 99-22, AJs:0.5, ATs-A6s, A5s:0.4, A4s:0.5, A3s:0.7, A2s, KQs:0.5, KJs:0.7, KTs-K2s, K9s:0.85, QJs-Q5s, QJs:0.8, JTs-J6s, T9s-T6s, 98s-95s, 87s-84s, 76s-74s, 65s:0.8, 64s, 63s:0.5, 54s:0.8, 53s, 43s:0.5, AQo:0.4, AJo:0.8, ATo-A7o, A6o:0.4, A5o:0.5, KQo-K9o, QJo-Q9o, JTo, J9o, T9o, 98o:0.5' },
  { kind: 'vsOpen', hero: 'BB', villain: 'BTN',
    raise: 'TT+, 99:0.4, AKs, AQs, AJs, ATs:0.5, A5s:0.7, A4s:0.6, A3s:0.4, A2s:0.3, KQs, KJs:0.6, KTs:0.4, K9s:0.2, QJs:0.5, QTs:0.3, Q9s:0.15, JTs:0.4, J9s:0.2, T9s:0.2, 76s:0.2, 65s:0.25, 54s:0.25, AKo, AQo, AJo:0.5, ATo:0.25, KQo:0.5, KJo:0.2',
    call: '99:0.6, 88-22, ATs:0.5, A9s-A6s, A5s:0.3, A4s:0.4, A3s:0.6, A2s:0.7, KJs:0.4, KTs:0.6, K9s:0.8, K8s-K2s, QJs:0.5, QTs:0.7, Q9s:0.85, Q8s-Q2s, JTs:0.6, J9s:0.8, J8s-J4s, T9s:0.8, T8s-T5s, 98s-95s, 87s-84s, 76s:0.8, 75s-73s, 65s:0.75, 64s, 63s, 54s:0.75, 53s, 52s:0.5, 43s, 42s:0.3, AJo:0.5, ATo:0.75, A9o-A2o, KQo:0.5, KJo:0.8, KTo-K5o, QJo-Q7o, JTo-J7o, T9o-T7o, 98o, 97o, 87o, 86o:0.5, 76o, 65o:0.5' },
  { kind: 'vsOpen', hero: 'BB', villain: 'SB',
    raise: '99+, 88:0.5, A9s+, A5s, A4s:0.7, A3s:0.5, KTs+, K9s:0.4, K5s:0.3, QTs+, Q6s:0.2, JTs:0.6, J7s:0.2, T9s:0.4, 98s:0.3, 87s:0.3, 76s:0.3, 65s:0.3, ATo+, A9o:0.3, KJo+, KTo:0.3, QJo:0.4',
    call: '88:0.5, 77-22, A8s-A6s, A3s:0.5, A4s:0.3, A2s, K9s:0.6, K8s-K2s, K5s:0.7, Q9s-Q2s, Q6s:0.8, J9s-J2s, J7s:0.8, JTs:0.4, T9s:0.6, T8s-T3s, 98s:0.7, 97s-94s, 87s:0.7, 86s-84s, 76s:0.7, 75s-73s, 65s:0.7, 64s-62s, 54s, 53s, 52s, 43s, 42s, A9o:0.7, A8o-A2o, KTo:0.7, K9o-K4o, QJo:0.6, QTo-Q7o, JTo-J7o, T9o-T7o, 98o-96o, 87o-85o, 76o, 75o, 65o, 54o:0.5' },
];

const VS_3BET: RawSpot[] = [
  { kind: 'vs3bet', hero: 'UTG',
    raise: 'KK+, QQ:0.5, AKs, A5s:0.3, AKo:0.6',
    call: 'QQ:0.5, JJ, TT, 99:0.5, 88:0.3, AQs, AJs:0.7, ATs:0.3, A4s:0.3, KQs, KJs:0.4, QJs:0.4, JTs:0.4, AKo:0.4, AQo:0.3' },
  { kind: 'vs3bet', hero: 'HJ',
    raise: 'KK+, QQ:0.5, AKs, A5s:0.4, A4s:0.2, AKo:0.7',
    call: 'QQ:0.5, JJ-99, 88:0.5, AQs, AJs, ATs:0.5, A4s:0.4, KQs, KJs:0.6, QJs:0.6, JTs:0.6, T9s:0.3, AKo:0.3, AQo:0.4' },
  { kind: 'vs3bet', hero: 'CO',
    raise: 'KK+, QQ:0.6, AKs, AQs:0.2, A5s:0.5, A4s:0.4, KQs:0.1, AKo',
    call: 'QQ:0.4, JJ-77, 66:0.5, AQs:0.8, AJs, ATs, A9s:0.4, A3s:0.3, KQs:0.9, KJs, KTs:0.6, QJs, QTs:0.5, JTs, T9s:0.7, 98s:0.5, 87s:0.3, AQo:0.7, AJo:0.3, KQo:0.3' },
  { kind: 'vs3bet', hero: 'BTN',
    raise: 'QQ+, JJ:0.3, AKs, AQs:0.3, A5s:0.6, A4s:0.5, A3s:0.3, K9s:0.2, AKo, AJo:0.15, KJo:0.1',
    call: 'JJ:0.7, TT-55, 44:0.6, 33:0.5, 22:0.4, AQs:0.7, AJs-A6s, A2s:0.4, KQs-KTs, K9s:0.8, QJs-Q9s, JTs, J9s, T9s, T8s:0.7, 98s, 97s:0.5, 87s, 76s, 65s, 54s:0.6, AQo, AJo:0.7, ATo:0.4, KQo, KJo:0.5, QJo:0.3' },
  { kind: 'vs3bet', hero: 'SB',
    raise: 'QQ+, JJ:0.4, AKs, AQs:0.3, A5s:0.5, A4s:0.4, K5s:0.2, AKo',
    call: 'JJ:0.6, TT-66, 55:0.5, AQs:0.7, AJs-A8s, KQs-KTs, QJs, QTs:0.6, JTs, T9s:0.7, 98s:0.5, 87s:0.3, AQo, AJo:0.5, KQo:0.6',
    note: 'SB 被 BB 3Bet 后没有位置，跟注范围要比 BTN 紧得多。' },
];

// ---------------- Live full-ring charts ----------------
// Live cash games: 9-handed, opens to about 3BB, lots of limping, players call too wide and rarely bluff.
// Early positions open tighter than in 6-max (more players left to act); value hands gain, thin bluffs lose.

const DEEP = '筹码 200BB 以上时：小对子、同花连张这类能做成大牌的牌更值钱；AJo、KQo 这类容易被压制的牌要更小心。';

const RFI9: RawSpot[] = [
  { kind: 'rfi9', hero: 'UTG', raise: '77+, 66:0.5, 55:0.3, ATs+, A5s:0.5, KTs+, QTs+, JTs, T9s:0.3, AJo+, KQo' },
  { kind: 'rfi9', hero: 'UTG+1', raise: '66+, 55:0.5, 44:0.3, A9s+, A5s, A4s:0.5, KTs+, QTs+, JTs, T9s:0.5, 98s:0.3, AJo+, KQo' },
  { kind: 'rfi9', hero: 'UTG+2', raise: '55+, 44:0.5, 33:0.3, A8s+, A5s-A4s, A3s:0.5, KTs+, K9s:0.5, QTs+, Q9s:0.3, J9s+, T9s, 98s:0.5, 87s:0.3, ATo+, KJo+, QJo:0.3' },
  { kind: 'rfi9', hero: 'LJ', raise: '44+, 33:0.5, 22:0.5, A2s+, K9s+, QTs+, Q9s:0.5, JTs, J9s:0.5, T9s, 98s:0.5, 87s:0.5, 76s:0.5, ATo+, KJo+, QJo:0.3' },
  { kind: 'rfi9', hero: 'HJ', raise: '33+, 22:0.5, A2s+, K7s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, 65s:0.5, ATo+, A9o:0.3, KTo+, QJo, QTo:0.3, JTo:0.3' },
  { kind: 'rfi9', hero: 'CO', raise: '22+, A2s+, K5s+, Q8s+, Q7s:0.5, J8s+, T8s+, T7s:0.5, 97s+, 86s+, 75s+, 65s, 64s:0.5, 54s, A8o+, A5o:0.5, KTo+, K9o:0.3, QTo+, JTo, T9o:0.3' },
  { kind: 'rfi9', hero: 'BTN', raise: '22+, A2s+, K2s+, Q4s+, Q3s:0.5, J6s+, J5s:0.5, T6s+, 96s+, 85s+, 75s+, 74s:0.5, 64s+, 53s+, 43s:0.5, A2o+, K8o+, K7o:0.5, Q9o+, Q8o:0.5, J8o+, T8o+, 98o, 87o:0.3',
    note: '线下的盲注常常防守太宽、翻牌后又打得被动，BTN 开池依然很赚；遇到喜欢 3Bet 的盲注，就把最差的那部分不同花牌去掉。' },
  { kind: 'rfi9', hero: 'SB', raise: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 53s:0.5, A2o+, K9o+, K8o:0.5, QTo+, Q9o:0.5, J9o+, T9o:0.5',
    note: '和 6 人桌一样用 Raise-or-Fold。线下 BB 很爱防守，最边缘的牌（K8o、Q9o 这类）可以直接弃。' },
];

/** Facing one limper. The BB can always check, so every hand it doesn't raise is a check (call). */
const ISO: RawSpot[] = [
  { kind: 'iso', hero: 'LJ',
    raise: '77+, A9s+, A5s:0.5, KTs+, QJs, JTs:0.5, AJo+, KQo',
    call: '66-22, A8s:0.5, A7s:0.5, A6s:0.5, A4s:0.5, A3s:0.5, A2s:0.5, QTs, JTs:0.5, J9s:0.3, T9s, 98s, 87s:0.5, 76s:0.5' },
  { kind: 'iso', hero: 'HJ',
    raise: '66+, A8s+, A5s-A4s, KTs+, QTs+, JTs, ATo+, KJo+',
    call: '55-22, A7s-A6s, A3s-A2s, K9s:0.5, Q9s:0.5, J9s, T9s, 98s, 87s, 76s, 65s:0.5' },
  { kind: 'iso', hero: 'CO',
    raise: '55+, A7s+, A5s-A2s, K9s+, Q9s+, J9s+, T9s, 98s:0.5, ATo+, KJo+, QJo:0.5',
    call: '44-22, A6s, K8s:0.5, T8s, 98s:0.5, 97s:0.5, 87s, 76s, 65s, 54s:0.5, KTo:0.3, QJo:0.5' },
  { kind: 'iso', hero: 'BTN',
    raise: '44+, A2s+, K8s+, Q9s+, J9s+, T9s, 98s, 87s:0.5, A9o+, KTo+, QTo+, JTo:0.5',
    call: '33-22, K7s:0.5, K6s:0.5, K5s:0.5, Q8s, J8s, T8s, 97s, 87s:0.5, 76s, 65s, 54s, A8o:0.3, JTo:0.5, T9o:0.3' },
  { kind: 'iso', hero: 'SB',
    raise: '77+, A9s+, A5s:0.6, KTs+, QJs, AJo+, KQo',
    call: '66-22, A8s-A6s, A5s:0.4, A4s-A2s, K9s-K6s, QTs-Q8s, J8s+, T8s+, 97s+, 86s+, 75s+, 64s+, 54s, ATo, A9o:0.5, KJo, KTo:0.5, QJo, JTo',
    note: 'SB 只要补 0.5BB 就能看 Flop，价格很好，所以可以补齐（Complete）很多牌；但翻牌后永远第一个行动，强牌要 Raise 把底池做大、把 Limper 赶走。' },
  { kind: 'iso', hero: 'BB',
    raise: '88+, ATs+, A5s:0.5, KQs, KJs:0.5, AJo+, KQo:0.5',
    note: 'BB 面对 Limp 可以免费看 Flop，永远不要弃牌。没有位置，所以只用强牌加注，其余全部 Check。' },
];

/*
 * Blind vs blind, the way solvers play it: the SB limps a lot of hands instead of raise-or-fold.
 * The SB raises its strongest hands plus some weak ones that play badly in a limped pot (polarised),
 * and limps the middle. The BB never folds to a limp; it raises for value and with some
 * of its worst hands as bluffs, and checks the rest.
 */
const BVB: RawSpot[] = [
  { kind: 'bvb', hero: 'SB',
    play: '22+, A2s+, K2s+, Q2s+, J2s+, T3s+, 94s+, 84s+, 73s+, 63s+, 52s+, 42s+, 32s, A2o+, K2o+, Q4o+, J6o+, T6o+, 96o+, 86o+, 75o+, 65o, 54o',
    raise: 'TT+, 99, 88:0.7, 77:0.5, 66:0.3, ATs+, A9s:0.5, A5s, A4s, A3s:0.5, KTs+, K9s:0.3, QJs:0.5, K4s:0.5, K3s:0.5, K2s:0.5, Q4s:0.5, Q3s:0.5, Q2s:0.4, J5s:0.4, J4s:0.4, T5s:0.4, T4s:0.3, ATo+, A9o:0.3, KJo+, KTo:0.3, QJo:0.3, K5o:0.5, K4o:0.5, K3o:0.4, Q6o:0.4, Q5o:0.4, J7o:0.4, J6o:0.3, T7o:0.4, T6o:0.3, 96o:0.3',
    note: '这是 Solver 常用的「SB 混合 Limp」打法：比 Raise-or-Fold 多赚一点，但要记的东西更多。刚开始学可以先用「Open 开池」里 SB 的 Raise-or-Fold 表。' },
  { kind: 'bvb', hero: 'BB', villain: 'SB',
    raise: 'TT+, 99:0.7, 88:0.5, 77:0.3, A8s+, A5s, A4s:0.6, KTs+, K9s:0.5, QTs+, JTs, T9s:0.5, A9o+, A8o:0.4, KJo+, KTo:0.5, QJo:0.5, K6s:0.3, Q6s:0.3, J7s:0.3, T7s:0.3, 96s:0.3, 85s:0.3, 74s:0.3, 63s:0.3, 52s:0.3, K7o:0.25, Q7o:0.25, J7o:0.25, T7o:0.25, 97o:0.25, 86o:0.25',
    note: 'SB Limp 说明他大概率没有最强的牌（强牌多数会加注），但他还会用一些强牌 Limp 来设陷阱，被你加注后会再加注（Limp-Raise）。所以加注的牌要么够强，要么是一些本来就很难打的弱牌当诈唬。' },
];

const IP = (hero: Position, villain?: Position) =>
  villain ? POSITIONS.indexOf(hero) > POSITIONS.indexOf(villain) && hero !== 'SB' && hero !== 'BB' : false;

function build(r: RawSpot): Spot {
  const base = { kind: r.kind, hero: r.hero, villain: r.villain, note: r.note, raise: parseRange(r.raise), call: parseRange(r.call ?? '') };
  if (r.play) {
    const play = parseRange(r.play);
    for (const [h, w] of base.raise) if (w > (play.get(h) ?? 0) + 1e-9) throw new Error(`${r.kind}-${r.hero}: ${h} raises more than it plays`);
    base.call = new Map([...play].map(([h, w]) => [h, +(w - (base.raise.get(h) ?? 0)).toFixed(4)] as [string, number]).filter(([, w]) => w > 0));
  }
  if (r.kind === 'bvb') {
    if (r.hero === 'BB') {
      base.call = new Map(ALL_HANDS.map((h) => [h, 1 - (base.raise.get(h) ?? 0)]));
      return { ...base, id: 'bvb-BB', title: 'BB 面对 SB Limp', raiseLabel: 'Raise', callLabel: 'Check',
        sizing: 'Raise 到 3.5–4BB（SB 只投了 1BB，所以比面对 Open 的 3Bet 小）；被 SB 再加注（Limp-Raise）时，只继续强牌' };
    }
    return { ...base, id: 'bvb-SB', title: 'SB 面对 BB（前面全部 Fold，可以 Limp）', raiseLabel: 'Raise', callLabel: 'Limp',
      sizing: 'Raise 到 3BB；Limp 就是补 0.5BB。Limp 后被 BB 加注：强牌再加注，可玩的牌跟注，最弱的弃掉' };
  }
  if (r.kind === 'rfi9') {
    return { ...base, id: `rfi9-${r.hero}`, title: `9 人桌 ${r.hero} Open（前面全部 Fold）`, raiseLabel: 'Raise', callLabel: 'Call',
      sizing: r.hero === 'SB' ? 'Raise 到 3–3.5BB' : 'Raise 到 3BB（线下常见尺寸；前面有人 Limp 时见「面对 Limp」）',
      note: [r.note, DEEP].filter(Boolean).join(' ') };
  }
  if (r.kind === 'iso') {
    const oop = r.hero === 'SB' || r.hero === 'BB';
    // In the BB every hand that isn't raised checks.
    if (r.hero === 'BB') base.call = new Map(ALL_HANDS.map((h) => [h, 1 - (base.raise.get(h) ?? 0)]));
    return { ...base, id: `iso-${r.hero}`, title: `${r.hero} 面对 1 个 Limper`,
      raiseLabel: 'Iso Raise', callLabel: r.hero === 'BB' ? 'Check' : r.hero === 'SB' ? '补齐' : '跟着 Limp',
      sizing: oop ? 'Iso Raise 到 5BB，每多 1 个 Limper 再加 1BB（没有位置，要大一点）' : 'Iso Raise 到 4BB，每多 1 个 Limper 再加 1BB',
      note: [r.note, '前面有 2 个以上 Limper 时：Iso Raise 只用更强的牌，小对子和同花连张更适合跟着 Limp 便宜看 Flop（赔率更好）。', DEEP].filter(Boolean).join(' ') };
  }
  if (r.kind === 'rfi') {
    return { ...base, id: `rfi-${r.hero}`, title: `${r.hero} Open（前面全部 Fold）`, raiseLabel: 'Raise', callLabel: 'Call',
      sizing: r.hero === 'SB' ? 'Raise 到 3BB' : 'Raise 到 2.5BB' };
  }
  if (r.kind === 'vsOpen') {
    return { ...base, id: `vs-${r.hero}-${r.villain}`, title: `${r.hero} 面对 ${r.villain} Open`, raiseLabel: '3Bet', callLabel: 'Call',
      sizing: IP(r.hero, r.villain) ? '3Bet 到约 3 倍（7.5BB）' : r.hero === 'BB' && r.villain === 'SB' ? '3Bet 到约 3 倍（9BB）' : '3Bet 到约 4 倍（10–11BB）' };
  }
  return { ...base, id: `3b-${r.hero}`, title: `${r.hero} Open 后被 3Bet`, raiseLabel: '4Bet', callLabel: 'Call',
    sizing: '4Bet 到约 2.2 倍；被后位 3Bet（你有位置）时可以略宽地 Call，被盲注 3Bet 时同样适用' };
}

// ---------------- Short stacks (push / fold) ----------------

/** Stack depths shown as charts. */
export const PUSH_STACKS = [5, 8, 10, 12, 15, 20];
/** Pushers by full-ring name and the number of players behind them. The 6-max UTG is the LJ here. */
export const PUSHERS: [Position, number][] = [['UTG', 8], ['UTG+1', 7], ['UTG+2', 6], ['LJ', 5], ['HJ', 4], ['CO', 3], ['BTN', 2], ['SB', 1]];
export const behindOf = (p: Position) => PUSHERS.find(([x]) => x === p)![1];

const fromThresholds = (code: string, stack: number) =>
  new Map(ALL_HANDS.filter((_, i) => parseInt(code[i], 36) >= stack).map((h) => [h, 1] as [string, number]));

function shortSpots(): Spot[] {
  const out: Spot[] = [];
  for (const ante of [false, true]) for (const stack of PUSH_STACKS) {
    const a = ante ? 'a' : '';
    const tag = `${stack}BB${ante ? '，有前注' : ''}`;
    const common = { stack, ante, call: new Map<string, number>(), callLabel: 'Call' };
    for (const [hero, k] of PUSHERS) {
      out.push({ ...common, id: `push-${hero}-${stack}${a}`, kind: 'push', hero, title: `${hero} 全下或弃牌（${tag}）`,
        raiseLabel: 'All-in', sizing: '直接全下（All-in），不要小加注',
        note: hero === 'LJ' ? '6 人桌的 UTG 后面有 5 个人，用这张表。' : undefined,
        raise: fromThresholds(PUSH[`${k}${a}`], stack) });
      for (const [caller, table] of [['SB', CALL_SB], ['BB', CALL_BB]] as const) {
        if (caller === 'SB' && k < 2) continue;
        out.push({ ...common, id: `cp-${caller}-${hero}-${stack}${a}`, kind: 'callpush', hero: caller, villain: hero,
          title: `${caller} 面对 ${hero} 全下（${tag}）`, raiseLabel: 'Call', sizing: '跟注全下：没有别的选择，只有 Call 或 Fold',
          raise: fromThresholds(table[`${k}${a}`], stack) });
      }
    }
  }
  return out;
}

const BASE: Spot[] = [...RFI, ...VS_OPEN, ...VS_3BET, ...RFI9, ...ISO, ...BVB].map(build);
export const SPOTS: Spot[] = [...BASE, ...shortSpots(), ...depthSpots(BASE, ALL_HANDS)];
/** The chart for a spot at a given depth (100 = the plain chart); falls back to the plain chart. */
export const atDepth = (s: Spot, d: 40 | 100 | 200): Spot => (d === 100 ? s : SPOT_BY_ID.get(`${s.id.split('@')[0]}@${d}`) ?? s);
/** A chart range written back out in range syntax. */
export function rangeText(m: Map<string, number>): string {
  return [...m].filter(([, w]) => w > 0).map(([h, w]) => (w < 1 ? `${h}:${w}` : h)).join(', ');
}

export const SPOT_BY_ID = new Map(SPOTS.map((s) => [s.id, s]));

// ---------------- Live game lookup ----------------

export type SpotLookup = { spot: Spot; caveat?: string } | { spot: null; reason: string };

/** Which chart applies to the hero (seat 0) right now, preflop. */
export function spotForGame(g: GameState, heroSeat = 0): SpotLookup {
  return spotFor({ n: g.players.length, button: g.button, heroSeat, bb: g.bb, stackStart: g.players[heroSeat].stackStart, actions: g.actions });
}

/** The context a preflop decision is made in: everything before the decision. */
export interface PreflopCtx { n: number; button: number; heroSeat: number; bb: number; stackStart: number; actions: LoggedAction[] }

/** Full-ring early seats have no 6-max chart of their own: use the nearest one. */
const AS_OPENER_6: Partial<Record<Position, Position>> = { 'UTG+1': 'UTG', 'UTG+2': 'UTG', LJ: 'UTG' };
const AS_DEFENDER_6: Partial<Record<Position, Position>> = { 'UTG+1': 'HJ', 'UTG+2': 'HJ', LJ: 'HJ' };

/** Which chart applies to the hero, given the actions taken so far this hand. */
export function spotFor(c: PreflopCtx): SpotLookup {
  const { n, heroSeat } = c;
  const g = { button: c.button, bb: c.bb };
  if (n < 6) return { spot: null, reason: '范围表适用于 6 人桌和 7–9 人的满桌。' };
  const full = n > 6;
  const hero = positionName(heroSeat, g.button, n) as Position;
  const pre = c.actions.filter((a) => a.street === 'preflop' && a.type !== 'post');
  const raises = pre.filter((a) => a.type === 'raise' || a.type === 'bet');
  const stackBB = c.stackStart / g.bb;
  // 6-max Open / facing Open / facing 3Bet have 40BB and 200BB versions; everything else is 100BB.
  const depth = full ? 100 : depthFor(stackBB);
  const D = (sp: Spot) => atDepth(sp, depth);
  const deep = stackBB <= 22
    ? `你的筹码只有约 ${stackBB.toFixed(0)}BB，这时更该看「短筹码」里的全下或弃牌表，不要按 100BB 的表小加注。`
    : depth !== 100 ? (Math.abs(stackBB - depth) > depth * 0.3 ? `你的筹码约 ${stackBB.toFixed(0)}BB，用的是 ${depth}BB 的表，仅供参考。` : undefined)
      : Math.abs(stackBB - 100) > 25 ? `你的筹码约 ${stackBB.toFixed(0)}BB，范围表按 100BB 计算，仅供参考。` : undefined;
  const fullNote = full ? '这手是满桌，这里借用 6 人桌的表：前位的范围比 6 人桌更紧，你继续的范围也应该紧一些。' : undefined;
  const join = (...xs: (string | undefined)[]) => xs.filter(Boolean).join(' ') || undefined;

  // 6-max with 22BB or less: the push/fold charts (6-max UTG uses the LJ chart: 5 players behind).
  const short = !full && stackBB <= 22;
  const nearest = PUSH_STACKS.reduce((a, b) => (Math.abs(b - stackBB) < Math.abs(a - stackBB) ? b : a));
  const fr = (p: Position): Position => (p === 'UTG' ? 'LJ' : p);
  const shortNote = `你的筹码约 ${stackBB.toFixed(0)}BB，按 ${nearest}BB 的全下或弃牌表（没有前注）。`;
  if (short && raises.length === 0 && !pre.some((a) => a.type === 'call') && hero !== 'BB') {
    const spot = SPOT_BY_ID.get(`push-${fr(hero)}-${nearest}`);
    if (spot) return { spot, caveat: shortNote };
  }
  if (short && raises.length === 1 && raises[0].allIn && (hero === 'SB' || hero === 'BB') && !pre.some((a) => a.type === 'call')) {
    const opener = positionName(raises[0].seat, g.button, n) as Position;
    const spot = SPOT_BY_ID.get(`cp-${hero}-${fr(opener)}-${nearest}`);
    if (spot) return { spot, caveat: shortNote };
  }

  if (raises.length === 0) {
    const limps = pre.filter((a) => a.type === 'call').length;
    if (limps === 1 && hero === 'BB' && positionName(pre.find((a) => a.type === 'call')!.seat, g.button, n) === 'SB') {
      return { spot: SPOT_BY_ID.get('bvb-BB')!, caveat: deep };
    }
    if (limps) {
      const near = AS_DEFENDER_6[hero] ? 'LJ' : hero;
      const spot = SPOT_BY_ID.get(`iso-${near}`);
      if (!spot) return { spot: null, reason: '前面有人 Limp，这个位置没有对应的表。' };
      return {
        spot,
        caveat: join(
          near !== hero ? `你在 ${hero}，按 LJ 的表看，范围再紧一点。` : undefined,
          limps > 1 ? `前面有 ${limps} 个人 Limp：Iso Raise 要更大（每多 1 人加 1BB），只用更强的牌；小对子、同花连张更适合跟着 Limp。` : undefined,
          deep,
        ),
      };
    }
    if (hero === 'BB') return { spot: null, reason: '没人加注，你可以免费 Check 看 Flop。' };
    return { spot: D(SPOT_BY_ID.get(full ? `rfi9-${hero}` : `rfi-${hero}`)!), caveat: deep };
  }
  if (raises.length === 1) {
    const opener = positionName(raises[0].seat, g.button, n) as Position;
    const plain = SPOT_BY_ID.get(`vs-${AS_DEFENDER_6[hero] ?? hero}-${AS_OPENER_6[opener] ?? opener}`);
    if (!plain) return { spot: null, reason: '这个位置组合没有范围表。' };
    const spot = D(plain);
    const firstRaiseIdx = pre.indexOf(raises[0]);
    const limpers = pre.slice(0, firstRaiseIdx).some((a) => a.type === 'call');
    const callers = pre.slice(firstRaiseIdx + 1).filter((a) => a.type === 'call').length;
    const openTo = raises[0].to ?? 0;
    const big = openTo / g.bb > 4 ? `对手 Open 到 ${(openTo / g.bb).toFixed(1)}BB，比标准大，应该更紧一些。` : undefined;
    return {
      spot,
      caveat: join(
        fullNote,
        callers ? `已经有 ${callers} 人跟注（Squeeze 场景）：3Bet 要更大，Call 的范围要更紧。` : undefined,
        limpers ? '前面有人 Limp，范围仅供参考。' : undefined,
        big, deep,
      ),
    };
  }
  if (raises.length === 2 && raises[0].seat === heroSeat) {
    const plain = SPOT_BY_ID.get(`3b-${AS_OPENER_6[hero] ?? hero}`);
    if (!plain) return { spot: null, reason: '这个位置没有范围表。' };
    const spot = D(plain);
    const tb = positionName(raises[1].seat, g.button, n);
    return { spot, caveat: join(`3Bet 来自 ${tb}。`, fullNote, deep) };
  }
  return { spot: null, reason: '4Bet 及以上的底池，范围表不覆盖。这时通常只继续 QQ+、AK 这类强牌。' };
}
