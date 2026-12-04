import { Card, rankOf, suitOf } from './cards';

export enum HandCategory {
  HighCard = 0,
  OnePair,
  TwoPair,
  Trips,
  Straight,
  Flush,
  FullHouse,
  Quads,
  StraightFlush,
}

export const CATEGORY_NAMES = ['High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'];

export interface HandValue {
  /** Higher is better; comparable across any two hands. */
  score: number;
  category: HandCategory;
  /** The five cards that make the hand. */
  best: Card[];
  name: string;
}

function encode(cat: HandCategory, ranks: number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 16 + (ranks[i] ?? 0);
  return s;
}

/** Highest straight in a 13-bit rank mask, or -1. Wheel (A-2-3-4-5) returns 3 ("5"). */
function straightHigh(mask: number): number {
  for (let h = 12; h >= 4; h--) {
    if (((mask >> (h - 4)) & 0b11111) === 0b11111) return h;
  }
  if ((mask & 0b1111) === 0b1111 && mask & (1 << 12)) return 3;
  return -1;
}

const straightRanks = (h: number) => (h === 3 ? [3, 2, 1, 0, 12] : [h, h - 1, h - 2, h - 3, h - 4]);

/** Evaluate the best 5-card hand out of 5 to 7 cards. */
export function evaluate(cards: Card[]): HandValue {
  const byRank: Card[][] = Array.from({ length: 13 }, () => []);
  const bySuit: Card[][] = [[], [], [], []];
  for (const c of cards) {
    byRank[rankOf(c)].push(c);
    bySuit[suitOf(c)].push(c);
  }
  const make = (category: HandCategory, best: Card[], ranks: number[]): HandValue => {
    let name = CATEGORY_NAMES[category];
    if (category === HandCategory.StraightFlush && ranks[0] === 12) name = 'Royal Flush';
    return { score: encode(category, ranks), category, best, name };
  };

  // Straight flush
  const flushSuit = bySuit.findIndex((s) => s.length >= 5);
  if (flushSuit >= 0) {
    const suited = bySuit[flushSuit];
    let mask = 0;
    for (const c of suited) mask |= 1 << rankOf(c);
    const h = straightHigh(mask);
    if (h >= 0) {
      const rs = straightRanks(h);
      return make(HandCategory.StraightFlush, rs.map((r) => suited.find((c) => rankOf(c) === r)!), [h]);
    }
  }

  const quads: number[] = [], trips: number[] = [], pairs: number[] = [], singles: number[] = [];
  for (let r = 12; r >= 0; r--) {
    const n = byRank[r].length;
    if (n === 4) quads.push(r);
    else if (n === 3) trips.push(r);
    else if (n === 2) pairs.push(r);
    else if (n === 1) singles.push(r);
  }
  // Highest card(s) not in the excluded ranks.
  const kickers = (exclude: number[], count: number): Card[] => {
    const out: Card[] = [];
    for (let r = 12; r >= 0 && out.length < count; r--) {
      if (exclude.includes(r)) continue;
      for (const c of byRank[r]) if (out.length < count) out.push(c);
    }
    return out;
  };

  if (quads.length) {
    const q = quads[0];
    const k = kickers([q], 1);
    return make(HandCategory.Quads, [...byRank[q], ...k], [q, rankOf(k[0])]);
  }

  if (trips.length && (trips.length > 1 || pairs.length)) {
    const t = trips[0];
    const p = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return make(HandCategory.FullHouse, [...byRank[t], ...byRank[p].slice(0, 2)], [t, p]);
  }

  if (flushSuit >= 0) {
    const best = [...bySuit[flushSuit]].sort((a, b) => rankOf(b) - rankOf(a)).slice(0, 5);
    return make(HandCategory.Flush, best, best.map(rankOf));
  }

  let mask = 0;
  for (const c of cards) mask |= 1 << rankOf(c);
  const sh = straightHigh(mask);
  if (sh >= 0) {
    return make(HandCategory.Straight, straightRanks(sh).map((r) => byRank[r][0]), [sh]);
  }

  if (trips.length) {
    const t = trips[0];
    const k = kickers([t], 2);
    return make(HandCategory.Trips, [...byRank[t], ...k], [t, ...k.map(rankOf)]);
  }

  if (pairs.length >= 2) {
    const [p1, p2] = pairs;
    const k = kickers([p1, p2], 1);
    return make(HandCategory.TwoPair, [...byRank[p1], ...byRank[p2], ...k], [p1, p2, rankOf(k[0])]);
  }

  if (pairs.length) {
    const p = pairs[0];
    const k = kickers([p], 3);
    return make(HandCategory.OnePair, [...byRank[p], ...k], [p, ...k.map(rankOf)]);
  }

  const best = kickers([], 5);
  return make(HandCategory.HighCard, best, best.map(rankOf));
}
