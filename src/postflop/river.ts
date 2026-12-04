import { Card, freshDeck, makeCard, rankOf, RANKS, shuffle, suitOf } from '../engine/cards';
import { evaluate, HandCategory } from '../engine/evaluator';
import { ALL_HANDS, combosOf, freqOf, SPOT_BY_ID } from '../gto/ranges';

/*
 * River bet sizing against the kinds of opponents met in live games.
 *
 * The line is always the same: BTN opens, the BB calls, the BTN bets the flop and the turn and gets
 * called twice, the BB checks the river. The BB's river range is his preflop calling range filtered
 * by what would call two bets: pairs and better always, draws mostly, the rest rarely.
 * Each opponent type calls with the top share of that range, a share that shrinks with the bet size:
 * a calling station barely cares about size, a tight player folds a lot to big bets.
 * Every option's EV is worked out against that, and the best one is the answer.
 */

export type Villain = 'station' | 'regular' | 'nit';

export const VILLAINS: Record<Villain, { name: string; desc: string; share: (b: number) => number }> = {
  station: { name: '跟注站', desc: '有一点牌就跟，下多大都差不多', share: (b) => (b <= 1 ? 0.82 - 0.06 * b : 0.55) },
  regular: { name: '普通玩家', desc: '下注越大，弃得越多', share: (b) => 0.95 / (1 + 1.5 * b) },
  nit: { name: '很紧的玩家', desc: '只用好牌跟注，面对大注弃得很多', share: (b) => 0.65 / (1 + 2 * b) },
};

/** Bet sizes as a fraction of the pot (0 = check). */
export const SIZES: { f: number; name: string }[] = [
  { f: 0, name: 'Check' },
  { f: 1 / 3, name: '1/3 池' },
  { f: 2 / 3, name: '2/3 池' },
  { f: 1, name: '满池' },
  { f: 1.5, name: '1.5 倍超池' },
];

/** Pot on the river after 2.5BB open + call, a 3BB flop bet and a 7.5BB turn bet, both called. */
export const RIVER_POT = 26.5;

type Rng = () => number;

function combos(label: string): [Card, Card][] {
  const hi = RANKS.indexOf(label[0]), lo = RANKS.indexOf(label[1]);
  const out: [Card, Card][] = [];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    if (hi === lo ? b <= a : label[2] === 's' ? a !== b : a === b) continue;
    out.push([makeCard(hi, a), makeCard(lo, b)]);
  }
  return out;
}

/** How likely a hand is to have called a flop and a turn bet, from where it stood on the turn. */
function continueWeight(hole: Card[], board4: Card[]): number {
  const all = [...hole, ...board4];
  const ranks = board4.map(rankOf);
  const pocket = rankOf(hole[0]) === rankOf(hole[1]);
  const paired = pocket || hole.some((c) => ranks.includes(rankOf(c)));
  // Flush draw (or better) using a hole card.
  for (let s = 0; s < 4; s++) {
    if (all.filter((c) => suitOf(c) === s).length >= 4 && hole.some((c) => suitOf(c) === s)) return paired ? 1 : 0.9;
  }
  if (paired) return 1;
  // Straight draws: four ranks inside any five-rank window (bit 0 is the ace played low).
  let mask = 0;
  for (const c of all) mask |= 1 << rankOf(c);
  const ext = (mask << 1) | ((mask >> 12) & 1);
  let best = 0;
  for (let lo = 0; lo <= 9; lo++) {
    const w = (ext >> lo) & 0b11111;
    let n = 0;
    for (let i = 0; i < 5; i++) if (w >> i & 1) n++;
    best = Math.max(best, n);
  }
  if (best >= 4) return 0.6;
  const top = Math.max(...ranks);
  if (hole.every((c) => rankOf(c) > top)) return 0.35;
  if (hole.some((c) => rankOf(c) === 12)) return 0.25;
  return 0.08;
}

export interface RiverRangeHand { cards: [Card, Card]; w: number; score: number }

/** The BB's river range after calling preflop, flop and turn. */
export function villainRiverRange(hero: Card[], board: Card[]): RiverRangeHand[] {
  const spot = SPOT_BY_ID.get('vs-BB-BTN')!;
  const dead = new Set([...hero, ...board]);
  const out: RiverRangeHand[] = [];
  for (const h of ALL_HANDS) {
    const f = freqOf(spot, h);
    const pre = f.call; // 3-bet hands left the line preflop
    if (pre <= 0) continue;
    for (const c of combos(h)) {
      if (dead.has(c[0]) || dead.has(c[1])) continue;
      const w = pre * continueWeight(c, board.slice(0, 4));
      out.push({ cards: c, w, score: evaluate([...c, ...board]).score });
    }
  }
  return out;
}

export interface SizeResult { f: number; name: string; bet: number; ev: number; callShare: number; winWhenCalled: number }

/** EV in BB of each size, net of what is already in the pot being "ours to win". */
export function sizeEVs(heroScore: number, range: RiverRangeHand[], villain: Villain, pot = RIVER_POT): SizeResult[] {
  const total = range.reduce((s, x) => s + x.w, 0);
  const sorted = [...range].sort((a, b) => b.score - a.score);
  const res = (x: RiverRangeHand) => (heroScore > x.score ? 1 : heroScore === x.score ? 0.5 : 0);
  return SIZES.map(({ f, name }) => {
    if (f === 0) {
      const eq = range.reduce((s, x) => s + x.w * res(x), 0) / total;
      return { f, name, bet: 0, ev: eq * pot, callShare: 0, winWhenCalled: eq };
    }
    const bet = pot * f;
    const share = VILLAINS[villain].share(f);
    // The villain calls with the strongest `share` of his range (by weight).
    let left = share * total, ev = 0, called = 0, won = 0;
    for (const x of sorted) {
      const callW = Math.min(x.w, Math.max(0, left));
      left -= callW;
      const foldW = x.w - callW;
      const r = res(x);
      ev += foldW * pot + callW * (r * (pot + bet) - (1 - r) * bet);
      called += callW;
      won += callW * r;
    }
    return { f, name, bet, ev: ev / total, callShare: share, winWhenCalled: called ? won / called : 0 };
  });
}

export interface RiverQuestion {
  hero: Card[];
  board: Card[];
  villain: Villain;
  results: SizeResult[];
  best: number;
  /** Options close enough to the best to count as fine (best included). */
  ok: number[];
  /** Hero's hand, as a category name. */
  heroCat: HandCategory;
  /** Share of the villain's river range the hero beats. */
  beats: number;
}

const pickWeighted = <T,>(items: T[], weight: (x: T) => number, rng: Rng): T => {
  const tot = items.reduce((s, x) => s + weight(x), 0);
  let r = rng() * tot;
  for (const x of items) { r -= weight(x); if (r <= 0) return x; }
  return items[items.length - 1];
};

/** A river spot with a clear best size (at least 3% of the pot better than the runner-up). */
export function riverQuestion(rng: Rng = Math.random): RiverQuestion {
  const open = SPOT_BY_ID.get('rfi-BTN')!;
  const heroHands = ALL_HANDS.filter((h) => freqOf(open, h).raise >= 0.5);
  // Aim for an even mix of answers; some sizes are rarely best, so give up on the target after a while.
  const target = pickWeighted([0, 1, 2, 3, 4], (i) => [0.3, 0.15, 0.15, 0.2, 0.2][i], rng);
  for (let attempt = 0; attempt < 600; attempt++) {
    const villain = pickWeighted<Villain>(['station', 'regular', 'nit'], (v) => (v === 'station' ? 0.45 : v === 'regular' ? 0.35 : 0.2), rng);
    const label = pickWeighted(heroHands, combosOf, rng);
    const hc = combos(label);
    const hero = hc[Math.floor(rng() * hc.length)];
    const deck = shuffle(freshDeck().filter((c) => c !== hero[0] && c !== hero[1]), rng);
    const board = deck.slice(0, 5);
    const hv = evaluate([...hero, ...board]);
    // Mostly made hands that use a hole card; some air for the bluffing lesson.
    const boardRanks = board.map(rankOf);
    const usesHole = hero[0] >> 2 === hero[1] >> 2 || hero.some((c) => boardRanks.includes(rankOf(c))) || hv.category >= HandCategory.Straight;
    if (!usesHole && rng() > 0.2) continue;
    const range = villainRiverRange(hero, board);
    const total = range.reduce((s, x) => s + x.w, 0);
    if (total < 20) continue;
    const results = sizeEVs(hv.score, range, villain);
    const order = results.map((_, i) => i).sort((a, b) => results[b].ev - results[a].ev);
    const tol = 0.03 * RIVER_POT;
    const ok = order.filter((i) => results[order[0]].ev - results[i].ev < tol);
    if (ok.length > 2) continue;
    if (attempt < 80 && !ok.includes(target)) continue;
    const beatsTmp = range.reduce((s, x) => s + x.w * (hv.score > x.score ? 1 : hv.score === x.score ? 0.5 : 0), 0) / total;
    // Hopeless made hands make dull check questions: keep only a few.
    if (usesHole && beatsTmp < 0.45 && rng() > 0.3) continue;
    const beats = range.reduce((s, x) => s + x.w * (hv.score > x.score ? 1 : hv.score === x.score ? 0.5 : 0), 0) / total;
    return { hero, board, villain, results, best: order[0], ok, heroCat: hv.category, beats };
  }
  throw new Error('no river spot found');
}
