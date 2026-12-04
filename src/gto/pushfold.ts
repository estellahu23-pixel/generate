import { EQ_B64 } from './pushfold-data';
import { ALL_HANDS, behindOf, combosOf, Spot, SPOT_BY_ID } from './ranges';

/*
 * Expected value of pushing and calling in the short-stack charts, worked out the same way as the
 * offline solve: chip EV, every stack equal, only the first caller matters, card removal ignored
 * except inside the hand-vs-hand equities.
 */

let eqTable: Uint8Array | null = null;
const IDX = new Map(ALL_HANDS.map((h, i) => [h, i]));

/** All-in equity of one starting hand against another. */
export function eqHand(a: string, b: string): number {
  if (!eqTable) eqTable = Uint8Array.from(atob(EQ_B64), (c) => c.charCodeAt(0));
  return eqTable[IDX.get(a)! * 169 + IDX.get(b)!] / 255;
}

/** Share of all combos in a range, and the hand's equity against it. */
export function vsRange(hand: string, range: Map<string, number>): { share: number; eq: number } {
  let w = 0, e = 0;
  for (const [h, f] of range) {
    const x = f * combosOf(h);
    w += x;
    e += x * eqHand(hand, h);
  }
  return { share: w / 1326, eq: w ? e / w : 0.5 };
}

const deadMoney = (ante?: boolean) => 1.5 + (ante ? 1 : 0);
const sfx = (s: Spot) => `${s.stack}${s.ante ? 'a' : ''}`;

export interface PushEV {
  /** Chance everyone folds. */
  foldAll: number;
  /** Chips won when everyone folds (BB). */
  steal: number;
  /** Equity when called, averaged over who calls. */
  eqCalled: number;
  /** Net result of pushing and of folding, in BB. */
  push: number;
  fold: number;
}

/** EV of shoving `hand` in a push chart, against the blinds' calling charts (other seats call like the SB). */
export function pushEV(spot: Spot, hand: string): PushEV {
  const k = behindOf(spot.hero);
  const S = spot.stack!, D = deadMoney(spot.ante);
  const pp = spot.hero === 'SB' ? 0.5 : 0;
  const bbCall = SPOT_BY_ID.get(`cp-BB-${spot.hero}-${sfx(spot)}`)!.raise;
  const sbCall = k >= 2 ? SPOT_BY_ID.get(`cp-SB-${spot.hero}-${sfx(spot)}`)!.raise : null;
  const callers = Array.from({ length: k }, (_, q) => (q === k - 1 ? { range: bbCall, posted: 1 } : { range: sbCall!, posted: q === k - 2 ? 0.5 : 0 }));
  let reach = 1, ev = 0, called = 0, eqSum = 0;
  for (const c of callers) {
    const v = vsRange(hand, c.range);
    const p = reach * v.share;
    ev += p * (v.eq * (2 * S + D - pp - c.posted) - S);
    called += p;
    eqSum += p * v.eq;
    reach *= 1 - v.share;
  }
  ev += reach * (D - pp);
  return { foldAll: reach, steal: D - pp, eqCalled: called ? eqSum / called : 0.5, push: ev, fold: -pp };
}

export interface CallEV { needed: number; eq: number; pushShare: number; call: number; fold: number }

/** EV of calling an all-in with `hand` in a call chart. */
export function callEV(spot: Spot, hand: string): CallEV {
  const S = spot.stack!, D = deadMoney(spot.ante);
  const pp = spot.villain === 'SB' ? 0.5 : 0;
  const posted = spot.hero === 'BB' ? 1 : 0.5;
  const push = SPOT_BY_ID.get(`push-${spot.villain}-${sfx(spot)}`)!.raise;
  const v = vsRange(hand, push);
  const pot = 2 * S + D - pp - posted;
  return { needed: (S - posted) / pot, eq: v.eq, pushShare: v.share, call: v.eq * pot - S, fold: -posted };
}
