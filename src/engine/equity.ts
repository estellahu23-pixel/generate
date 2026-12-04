import { Card, RANKS, rankOf } from './cards';
import { evaluate } from './evaluator';

/** Chen formula score for a starting hand (classic quick preflop strength estimate). */
export function chenScore(r1: number, r2: number, suited: boolean): number {
  const [hi, lo] = r1 >= r2 ? [r1, r2] : [r2, r1];
  const base = (r: number) => (r === 12 ? 10 : r === 11 ? 8 : r === 10 ? 7 : r === 9 ? 6 : (r + 2) / 2);
  let s = base(hi);
  if (hi === lo) return Math.max(5, s * 2);
  if (suited) s += 2;
  const gap = hi - lo - 1;
  s -= [0, 1, 2, 4][gap] ?? 5;
  if (gap <= 1 && hi < 10) s += 1;
  return Math.ceil(s);
}

export interface StartingHand { label: string; hi: number; lo: number; suited: boolean; pair: boolean; combos: number; rankPct: number }

/** All 169 starting hands, strongest first, with the percentile ("top x%") each one reaches. */
export const STARTING_HANDS: StartingHand[] = (() => {
  const list: Omit<StartingHand, 'rankPct'>[] = [];
  for (let hi = 12; hi >= 0; hi--) {
    for (let lo = hi; lo >= 0; lo--) {
      if (hi === lo) list.push({ label: RANKS[hi] + RANKS[lo], hi, lo, suited: false, pair: true, combos: 6 });
      else {
        list.push({ label: RANKS[hi] + RANKS[lo] + 's', hi, lo, suited: true, pair: false, combos: 4 });
        list.push({ label: RANKS[hi] + RANKS[lo] + 'o', hi, lo, suited: false, pair: false, combos: 12 });
      }
    }
  }
  const key = (h: Omit<StartingHand, 'rankPct'>) =>
    chenScore(h.hi, h.lo, h.suited) * 1000 + (h.pair ? 500 : 0) + h.hi * 13 + h.lo;
  list.sort((a, b) => key(b) - key(a));
  let cum = 0;
  return list.map((h) => {
    cum += h.combos;
    return { ...h, rankPct: cum / 1326 };
  });
})();

const PCT_BY_LABEL = new Map(STARTING_HANDS.map((h) => [h.label, h.rankPct]));

/** Fraction of hands at least as strong as this one (0.02 = top 2%). */
export function preflopPercentile(a: Card, b: Card): number {
  const r1 = rankOf(a), r2 = rankOf(b);
  const [hi, lo] = r1 >= r2 ? [r1, r2] : [r2, r1];
  const suited = (a & 3) === (b & 3);
  const label = hi === lo ? RANKS[hi] + RANKS[lo] : RANKS[hi] + RANKS[lo] + (suited ? 's' : 'o');
  return PCT_BY_LABEL.get(label) ?? 1;
}

/**
 * Monte Carlo equity of `hole` against `opponents` random hands, given a partial board.
 * Ties count as a split share. Returns 0..1.
 */
export function equityVsRandom(hole: Card[], board: Card[], opponents: number, iterations = 400): number {
  const used = new Set([...hole, ...board]);
  const rest: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length;
  let total = 0;
  for (let it = 0; it < iterations; it++) {
    // Partial Fisher-Yates: draw just the cards we need.
    const draw = need + opponents * 2;
    for (let i = 0; i < draw; i++) {
      const j = i + Math.floor(Math.random() * (rest.length - i));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    const fullBoard = board.concat(rest.slice(0, need));
    const mine = evaluate(hole.concat(fullBoard)).score;
    let ties = 0, lose = false;
    for (let o = 0; o < opponents; o++) {
      const s = evaluate([rest[need + o * 2], rest[need + o * 2 + 1], ...fullBoard]).score;
      if (s > mine) { lose = true; break; }
      if (s === mine) ties++;
    }
    if (!lose) total += 1 / (ties + 1);
  }
  return total / iterations;
}
