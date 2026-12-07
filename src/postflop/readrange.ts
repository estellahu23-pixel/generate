import { rangeCombos } from '../engine/calc';
import { Card, freshDeck, rankOf } from '../engine/cards';
import { evaluate, HandCategory } from '../engine/evaluator';
import type { LoggedAction } from '../engine/game';
import { classify, CLASSES, Dist, HClass } from './board';

/*
 * Reading a range street by street: start from the preflop chart, then keep the share of each hand
 * class that would take the action we saw. The weights below are how a solid regular plays; they
 * are rules of thumb, not solver output, and an unusual opponent (a station, a maniac) bends them.
 */

export type Street = 'flop' | 'turn' | 'river';
export type Act = 'bet' | 'check' | 'call' | 'raise';
/** One action in the line. `frac` is the bet size as a share of the pot (for bets, raises and the bet being called). */
export interface LineAct { street: Street; act: Act; frac?: number }

export const BOARD_N: Record<Street, number> = { flop: 3, turn: 4, river: 5 };
const STREET_CN: Record<Street, string> = { flop: 'Flop', turn: 'Turn', river: 'River' };

/** Hand class on a 3-5 card board. On the river draws have missed: they are air unless they paired. */
export function classAt(hole: Card[], board: Card[]): HClass {
  if (board.length < 5) return classify(hole, board);
  const e = evaluate([...hole, ...board]);
  const hr = hole.map(rankOf), br = board.map(rankOf);
  const top = Math.max(...br);
  const pocket = hr[0] === hr[1];
  const holePairs = new Set<number>();
  if (pocket) holePairs.add(hr[0]);
  for (const r of hr) if (br.includes(r)) holePairs.add(r);
  const trips = (pocket && br.includes(hr[0])) || hr.some((r) => br.filter((x) => x === r).length >= 2);
  // A straight or flush that is all on the board is everyone's hand, not yours.
  const boardOnly = evaluate(board).score === e.score;
  if (!boardOnly && (e.category >= HandCategory.Straight || trips || (e.category >= HandCategory.TwoPair && holePairs.size >= 2))) return 'strong';
  if (holePairs.size) {
    const p = Math.max(...holePairs);
    return (pocket && hr[0] > top) || p === top ? 'top' : 'mid';
  }
  return 'air';
}

type W6 = Record<HClass, number>;
const w = (strong: number, top: number, mid: number, draw: number, weakdraw: number, air: number): W6 => ({ strong, top, mid, draw, weakdraw, air });

// Share of each class that takes the action. Flop/turn and river differ: on the river there are no draws left.
const BET_SMALL = w(1, 0.95, 0.6, 0.9, 0.5, 0.4);
const BET_BIG = w(1, 0.8, 0.15, 0.85, 0.3, 0.25);
const CHECK = w(0.25, 0.45, 0.85, 0.4, 0.75, 0.8);
const CALL_SMALL = w(0.8, 1, 0.85, 0.95, 0.55, 0.15);
const CALL_BIG = w(0.85, 0.95, 0.55, 0.9, 0.25, 0.05);
const RAISE = w(1, 0.12, 0.02, 0.35, 0.08, 0.06);
const R_BET_SMALL = w(1, 0.9, 0.35, 0, 0, 0.2);
const R_BET_BIG = w(1, 0.55, 0.05, 0, 0, 0.25);
const R_CHECK = w(0.3, 0.55, 0.9, 0, 0, 0.75);
const R_CALL_SMALL = w(0.8, 1, 0.65, 0, 0, 0.05);
const R_CALL_BIG = w(0.85, 0.9, 0.3, 0, 0, 0.02);
const R_RAISE = w(1, 0.05, 0, 0, 0, 0.05);

export function actWeights(a: LineAct): W6 {
  const big = (a.frac ?? 0.5) > 0.55;
  const river = a.street === 'river';
  switch (a.act) {
    case 'bet': return river ? (big ? R_BET_BIG : R_BET_SMALL) : big ? BET_BIG : BET_SMALL;
    case 'check': return river ? R_CHECK : CHECK;
    case 'call': return river ? (big ? R_CALL_BIG : R_CALL_SMALL) : big ? CALL_BIG : CALL_SMALL;
    case 'raise': return river ? R_RAISE : RAISE;
  }
}

const sizeText = (f?: number) => (f === undefined ? '' : f <= 0.4 ? '小注' : f <= 0.6 ? '半池' : f <= 0.85 ? '大注' : '超大注');
export function actText(a: LineAct): string {
  const s = STREET_CN[a.street];
  switch (a.act) {
    case 'bet': return `${s} 下${sizeText(a.frac)}`;
    case 'check': return `${s} Check`;
    case 'call': return `${s} 跟注${a.frac !== undefined ? `（对手下${sizeText(a.frac)}）` : ''}`;
    case 'raise': return `${s} 加注`;
  }
}

export interface Combo { a: Card; b: Card; w: number; pre: number }
export interface Step { label: string; dist: Dist; combos: number }

function distOf(cs: Combo[], board: Card[]): { dist: Dist; combos: number } {
  const d: Dist = { strong: 0, top: 0, mid: 0, draw: 0, weakdraw: 0, air: 0 };
  let t = 0;
  for (const c of cs) { if (c.w <= 0) continue; d[classAt([c.a, c.b], board)] += c.w; t += c.w; }
  for (const k of CLASSES) d[k] = t ? d[k] / t : 0;
  return { dist: d, combos: Math.round(t) };
}

/**
 * Narrow a preflop range along a line. `board` holds at least as many cards as the last street needs;
 * `dead` are cards the reader can see (their own hand). Returns the weighted combos and one step per action.
 */
export function readLine(range: string, board: Card[], line: LineAct[], dead: Card[] = [], preLabel = '翻前范围'): { combos: Combo[]; steps: Step[] } {
  const d = new Set([...board, ...dead]);
  let combos: Combo[] = rangeCombos(range).filter((c) => !d.has(c.a) && !d.has(c.b)).map((c) => ({ a: c.a, b: c.b, w: c.w, pre: c.w }));
  const steps: Step[] = [{ label: preLabel, ...distOf(combos, board.slice(0, 3)) }];
  for (const a of line) {
    const b = board.slice(0, BOARD_N[a.street]);
    const wt = actWeights(a);
    combos = combos.map((c) => ({ ...c, w: c.w * wt[classAt([c.a, c.b], b)] }));
    steps.push({ label: actText(a), ...distOf(combos, b) });
  }
  return { combos: combos.filter((c) => c.w > 0), steps };
}

/** The line of one player after the flop, read from the hand's action log. */
export function lineFromActions(actions: LoggedAction[], seat: number): LineAct[] {
  const out: LineAct[] = [];
  let pot = 0;
  let street = '';
  let streetMax = 0;
  const put = new Map<number, number>();
  for (const a of actions) {
    if (a.street !== street) { street = a.street; streetMax = 0; put.clear(); }
    if (a.street !== 'preflop' && a.seat === seat && a.type !== 'post' && a.type !== 'fold') {
      // The bet being called, against the pot before it went in.
      const facing = streetMax - (put.get(seat) ?? 0);
      const frac = a.type === 'call' ? facing / Math.max(1, pot - facing) : a.type === 'bet' ? a.amount / Math.max(1, pot) : undefined;
      out.push({ street: a.street as Street, act: a.type === 'bet' ? 'bet' : a.type === 'raise' ? 'raise' : a.type === 'call' ? 'call' : 'check', frac });
    }
    pot += a.amount;
    put.set(a.seat, (put.get(a.seat) ?? 0) + a.amount);
    streetMax = Math.max(streetMax, put.get(a.seat)!);
  }
  return out;
}

/** Equity of a hand against weighted combos, running out the board. */
export function equityVsCombos(hero: Card[], combos: Combo[], board: Card[], rng: () => number, samples = 2000): number {
  const cs = combos.filter((c) => !hero.includes(c.a) && !hero.includes(c.b) && c.w > 0);
  if (!cs.length) return 0.5;
  const cum: number[] = [];
  let t = 0;
  for (const c of cs) { t += c.w; cum.push(t); }
  const deck = freshDeck().filter((c) => !board.includes(c) && !hero.includes(c));
  let win = 0;
  for (let i = 0; i < samples; i++) {
    const r = rng() * t;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    const v = cs[lo];
    const full = [...board];
    while (full.length < 5) {
      const c = deck[Math.floor(rng() * deck.length)];
      if (c !== v.a && c !== v.b && !full.includes(c)) full.push(c);
    }
    const x = evaluate([...hero, ...full]).score, y = evaluate([v.a, v.b, ...full]).score;
    win += x > y ? 1 : x === y ? 0.5 : 0;
  }
  return win / samples;
}
