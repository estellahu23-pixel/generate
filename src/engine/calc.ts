import { parseRange } from '../gto/ranges';
import { Card, makeCard, RANKS } from './cards';
import { evaluate } from './evaluator';

/**
 * Equity calculator for 2-6 players. Each player is either known cards
 * (0, 1 or 2 of them; missing cards are dealt at random) or a weighted range.
 * Exact enumeration when every hand is known and the runouts are few enough,
 * otherwise Monte Carlo in small batches so the UI can show progress.
 */

export type PlayerSpec = { kind: 'cards'; cards: Card[] } | { kind: 'range'; text: string };

interface Combo { a: Card; b: Card; w: number }
interface Prepared {
  kind: 'exact' | 'partial' | 'range';
  cards: Card[];
  combos: Combo[];
  /** Prefix sums of combo weights for sampling. */
  cum: number[];
}

export interface CalcResult {
  /** Share of the pot won, per player (0..1). */
  equity: number[];
  /** Outright wins, per player (0..1). */
  win: number[];
  /** Split pots this player was part of (0..1). */
  tie: number[];
  /** River hand category counts for player 0 (index = HandCategory). */
  heroCategories: number[];
  samples: number;
  exact: boolean;
  /** Total runouts for an exact run. */
  space?: number;
  done: boolean;
}

const SUITED_PAIRS: [number, number][] = [[0, 0], [1, 1], [2, 2], [3, 3]];
const OFF_PAIRS: [number, number][] = [];
const PAIR_PAIRS: [number, number][] = [];
for (let s1 = 0; s1 < 4; s1++) {
  for (let s2 = 0; s2 < 4; s2++) {
    if (s1 !== s2) OFF_PAIRS.push([s1, s2]);
    if (s1 < s2) PAIR_PAIRS.push([s1, s2]);
  }
}

/** Concrete card pairs for a label like "AKs", "T9o", "77". */
export function combosForLabel(label: string): [Card, Card][] {
  const hi = RANKS.indexOf(label[0]), lo = RANKS.indexOf(label[1]);
  const suits = hi === lo ? PAIR_PAIRS : label[2] === 's' ? SUITED_PAIRS : OFF_PAIRS;
  return suits.map(([s1, s2]) => [makeCard(hi, s1), makeCard(lo, s2)]);
}

/** Range text to weighted combos. Throws on bad syntax. Empty text = every hand. */
export function rangeCombos(text: string): Combo[] {
  const m = parseRange(text.trim() ? text : '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o');
  const out: Combo[] = [];
  for (const [label, w] of m) if (w > 0) for (const [a, b] of combosForLabel(label)) out.push({ a, b, w });
  return out;
}

export class CalcError extends Error {}

export class EquityCalc {
  private players: Prepared[];
  private board: Card[];
  private n: number;
  private eq: number[];
  private wins: number[];
  private ties: number[];
  private cats = Array(9).fill(0);
  private samples = 0;
  private exactRuns: Card[][] | null = null;
  private exactIdx = 0;
  readonly exact: boolean;

  constructor(specs: PlayerSpec[], board: Card[], private maxSamples = 200_000) {
    if (specs.length < 2 || specs.length > 6) throw new CalcError('需要 2 到 6 名玩家');
    if (board.length > 5 || board.length === 1 || board.length === 2) throw new CalcError('公共牌要么不填，要么至少 3 张（Flop）');
    this.board = board;
    this.n = specs.length;
    this.eq = Array(this.n).fill(0);
    this.wins = Array(this.n).fill(0);
    this.ties = Array(this.n).fill(0);

    const fixed = new Set<Card>();
    const claim = (c: Card) => {
      if (fixed.has(c)) throw new CalcError('同一张牌被用了两次');
      fixed.add(c);
    };
    board.forEach(claim);
    this.players = specs.map((s, i) => {
      if (s.kind === 'cards') {
        if (s.cards.length > 2) throw new CalcError(`玩家 ${i + 1} 只能有两张牌`);
        s.cards.forEach(claim);
        return { kind: s.cards.length === 2 ? 'exact' : 'partial', cards: s.cards, combos: [], cum: [] };
      }
      let combos: Combo[];
      try {
        combos = rangeCombos(s.text);
      } catch (e) {
        throw new CalcError(`玩家 ${i + 1} 的范围写法有误：${(e as Error).message}`);
      }
      return { kind: 'range', cards: [], combos, cum: [] };
    });
    // Drop range combos that clash with fixed cards; build sampling tables.
    for (const [i, p] of this.players.entries()) {
      if (p.kind !== 'range') continue;
      p.combos = p.combos.filter((c) => !fixed.has(c.a) && !fixed.has(c.b));
      if (!p.combos.length) throw new CalcError(`玩家 ${i + 1} 的范围里没有可用的手牌（都和已知牌冲突）`);
      let t = 0;
      p.cum = p.combos.map((c) => (t += c.w));
    }

    const allExact = this.players.every((p) => p.kind === 'exact');
    const need = 5 - board.length;
    const left = 52 - fixed.size;
    const space = need === 0 ? 1 : binom(left, need);
    this.exact = allExact && space <= 60_000;
    if (this.exact) {
      const rest: Card[] = [];
      for (let c = 0; c < 52; c++) if (!fixed.has(c)) rest.push(c);
      this.exactRuns = need === 0 ? [[]] : choose(rest, need);
    }
  }

  /** Run for about `budgetMs` milliseconds and return the result so far. */
  step(budgetMs = 12): CalcResult {
    const end = performance.now() + budgetMs;
    if (this.exactRuns) {
      while (this.exactIdx < this.exactRuns.length && performance.now() < end) {
        const stop = Math.min(this.exactRuns.length, this.exactIdx + 500);
        for (; this.exactIdx < stop; this.exactIdx++) {
          this.score(this.players.map((p) => p.cards), this.board.concat(this.exactRuns[this.exactIdx]));
        }
      }
      return this.result(this.exactIdx >= this.exactRuns.length);
    }
    while (this.samples < this.maxSamples && performance.now() < end) {
      for (let k = 0; k < 200 && this.samples < this.maxSamples; k++) this.sampleOnce();
    }
    return this.result(this.samples >= this.maxSamples);
  }

  /** Run to completion (tests, small jobs). */
  runAll(): CalcResult {
    let r = this.step(1e9);
    while (!r.done) r = this.step(1e9);
    return r;
  }

  private attempts = 0;

  private sampleOnce() {
    const used = new Uint8Array(52);
    for (const c of this.board) used[c] = 1;
    for (const p of this.players) for (const c of p.cards) used[c] = 1;
    const hands: Card[][] = Array(this.n);
    // Ranges first (in random order so no player is always sampled last), then random cards.
    const order = this.players.map((_, i) => i).sort(() => Math.random() - 0.5);
    for (const i of order) {
      const p = this.players[i];
      if (p.kind !== 'range') continue;
      let got: Combo | null = null;
      for (let t = 0; t < 100; t++) {
        const c = p.combos[lowerBound(p.cum, Math.random() * p.cum[p.cum.length - 1])];
        if (!used[c.a] && !used[c.b]) { got = c; break; }
      }
      if (!got) {
        // Ranges this narrow almost never collide; give up on this deal.
        if (++this.attempts > this.maxSamples * 5) this.samples = this.maxSamples;
        return;
      }
      used[got.a] = used[got.b] = 1;
      hands[i] = [got.a, got.b];
    }
    const deck: Card[] = [];
    for (let c = 0; c < 52; c++) if (!used[c]) deck.push(c);
    let d = 0;
    const draw = () => {
      const j = d + Math.floor(Math.random() * (deck.length - d));
      const c = deck[j];
      deck[j] = deck[d];
      deck[d++] = c;
      return c;
    };
    for (let i = 0; i < this.n; i++) {
      const p = this.players[i];
      if (p.kind === 'exact') hands[i] = p.cards;
      else if (p.kind === 'partial') hands[i] = p.cards.length === 1 ? [p.cards[0], draw()] : [draw(), draw()];
    }
    const board = this.board.slice();
    while (board.length < 5) board.push(draw());
    this.score(hands, board);
  }

  private score(hands: Card[][], board: Card[]) {
    let best = -1, count = 0;
    const scores = hands.map((h, i) => {
      const v = evaluate(h.concat(board));
      if (i === 0) this.cats[v.category]++;
      return v.score;
    });
    for (const s of scores) {
      if (s > best) { best = s; count = 1; } else if (s === best) count++;
    }
    for (let i = 0; i < this.n; i++) {
      if (scores[i] !== best) continue;
      this.eq[i] += 1 / count;
      if (count === 1) this.wins[i]++;
      else this.ties[i]++;
    }
    this.samples++;
  }

  private result(done: boolean): CalcResult {
    const s = this.samples || 1;
    return {
      equity: this.eq.map((x) => x / s),
      win: this.wins.map((x) => x / s),
      tie: this.ties.map((x) => x / s),
      heroCategories: this.cats.map((x) => x / s),
      samples: this.samples,
      exact: this.exact,
      space: this.exactRuns?.length,
      done,
    };
  }
}

function lowerBound(cum: number[], x: number): number {
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] > x) hi = mid; else lo = mid + 1;
  }
  return lo;
}

function binom(n: number, k: number): number {
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
}

function choose(items: Card[], k: number): Card[][] {
  const out: Card[][] = [];
  const pick: Card[] = [];
  const rec = (start: number) => {
    if (pick.length === k) { out.push(pick.slice()); return; }
    for (let i = start; i <= items.length - (k - pick.length); i++) {
      pick.push(items[i]);
      rec(i + 1);
      pick.pop();
    }
  };
  rec(0);
  return out;
}

/** Approximate 95% margin of error for a Monte Carlo equity estimate. */
export const marginOfError = (p: number, n: number) => (n ? 1.96 * Math.sqrt((p * (1 - p)) / n) : 1);
